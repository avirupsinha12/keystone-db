import {
  open,
  mkdir,
  rename,
  stat,
} from "node:fs/promises";
import { dirname } from "node:path";
import { constants as fsConstants } from "node:fs";

export type WalRecordType = "BEGIN" | "WRITE" | "COMMIT" | "ABORT";

export interface WalRecord {
  lsn: number;       // log sequence number
  txId: number;
  type: WalRecordType;
  pageId?: number;
  data?: Buffer;
}

const MAGIC = 0x4b53_544c; // "KSTL"
const HEADER_FIXED_BYTES =
  4 /* magic */ +
  4 /* lsn */ +
  4 /* txId */ +
  1 /* type */ +
  4 /* pageId */ +
  4 /* dataLen */ +
  4 /* crc32 */;

function encodeType(type: WalRecordType): number {
  switch (type) {
    case "BEGIN":  return 1;
    case "WRITE":  return 2;
    case "COMMIT": return 3;
    case "ABORT":  return 4;
  }
}

function decodeType(byte: number): WalRecordType {
  switch (byte) {
    case 1: return "BEGIN";
    case 2: return "WRITE";
    case 3: return "COMMIT";
    case 4: return "ABORT";
    default: throw new Error(`Unknown WAL record type byte: ${byte}`);
  }
}

function crc32(buf: Buffer): number {
  let crc = 0xFFFF_FFFF;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xEDB8_8320 : 0);
    }
  }
  return (crc ^ 0xFFFF_FFFF) >>> 0;
}

export class WAL {
  private lsn = 0;

  private constructor(
    private readonly walPath: string,
    private readonly handle: Awaited<ReturnType<typeof open>>,
    private records: WalRecord[],
  ) {
    this.lsn = records.length > 0 ? (records[records.length - 1]!.lsn + 1) : 0;
  }

  static async open(walPath: string): Promise<WAL> {
    await mkdir(dirname(walPath), { recursive: true });

    let handle: Awaited<ReturnType<typeof open>>;
    try {
      handle = await open(walPath, fsConstants.O_RDWR | fsConstants.O_CREAT);
    } catch (err) {
      throw new Error(`Cannot open WAL at ${walPath}: ${String(err)}`);
    }

    const records = await WAL.readAllRecords(handle);
    return new WAL(walPath, handle, records);
  }

  get path(): string {
    return this.walPath;
  }

  get recordCount(): number {
    return this.records.length;
  }

  async append(txId: number, type: WalRecordType, pageId?: number, data?: Buffer): Promise<number> {
    const lsn = this.lsn;
    const record: WalRecord = {
      lsn,
      txId,
      type,
      ...(pageId !== undefined ? { pageId } : {}),
      ...(data !== undefined ? { data } : {}),
    };

    const encoded = WAL.encode(record);
    const fileStats = await this.handle.stat();
    const offset = fileStats.size;

    const { bytesWritten } = await this.handle.write(encoded, 0, encoded.length, offset);
    if (bytesWritten !== encoded.length) {
      throw new Error(`WAL short write: wrote ${bytesWritten}/${encoded.length}`);
    }
    await this.handle.sync();

    this.records.push(record);
    this.lsn += 1;
    return lsn;
  }

  async checkpoint(upToLsn: number): Promise<void> {
    const remaining = this.records.filter((r) => r.lsn > upToLsn);
    const tmpPath = this.walPath + ".tmp";

    const tmp = await open(tmpPath, fsConstants.O_RDWR | fsConstants.O_CREAT | fsConstants.O_TRUNC);
    for (const record of remaining) {
      const encoded = WAL.encode(record);
      await tmp.write(encoded, 0, encoded.length);
    }
    await tmp.sync();
    await tmp.close();

    await rename(tmpPath, this.walPath);

    // Reopen and replace handle
    await this.handle.close();
    const newHandle = await open(this.walPath, fsConstants.O_RDWR | fsConstants.O_CREAT);
    // @ts-expect-error reassigning private readonly handle post-checkpoint
    (this as { handle: typeof newHandle }).handle = newHandle;

    this.records = remaining;
  }

  /** Return all WRITE records for committed transactions — used during recovery. */
  recoverCommitted(): WalRecord[] {
    const committed = new Set<number>();
    const aborted = new Set<number>();

    for (const r of this.records) {
      if (r.type === "COMMIT") committed.add(r.txId);
      if (r.type === "ABORT")  aborted.add(r.txId);
    }

    return this.records.filter(
      (r) => r.type === "WRITE" && committed.has(r.txId) && !aborted.has(r.txId),
    );
  }

  uncommittedTransactions(): Set<number> {
    const begun = new Set<number>();
    const closed = new Set<number>();

    for (const r of this.records) {
      if (r.type === "BEGIN")  begun.add(r.txId);
      if (r.type === "COMMIT" || r.type === "ABORT") closed.add(r.txId);
    }

    for (const id of closed) begun.delete(id);
    return begun;
  }

  async close(): Promise<void> {
    await this.handle.close();
  }

  private static encode(record: WalRecord): Buffer {
    const data = record.data ?? Buffer.alloc(0);
    const header = Buffer.alloc(HEADER_FIXED_BYTES);
    let offset = 0;

    header.writeUInt32BE(MAGIC, offset);               offset += 4;
    header.writeUInt32BE(record.lsn, offset);          offset += 4;
    header.writeUInt32BE(record.txId, offset);         offset += 4;
    header.writeUInt8(encodeType(record.type), offset); offset += 1;
    header.writeUInt32BE(record.pageId ?? 0, offset);  offset += 4;
    header.writeUInt32BE(data.length, offset);         offset += 4;

    const checkPayload = Buffer.concat([header.subarray(0, offset), data]);
    const crc = crc32(checkPayload);
    header.writeUInt32BE(crc, offset);

    return Buffer.concat([header, data]);
  }

  private static async readAllRecords(
    handle: Awaited<ReturnType<typeof open>>,
  ): Promise<WalRecord[]> {
    const records: WalRecord[] = [];

    let fileOffset = 0;
    const fileStat = await handle.stat();
    const fileSize = fileStat.size;

    while (fileOffset + HEADER_FIXED_BYTES <= fileSize) {
      const header = Buffer.alloc(HEADER_FIXED_BYTES);
      const { bytesRead } = await handle.read(header, 0, HEADER_FIXED_BYTES, fileOffset);
      if (bytesRead !== HEADER_FIXED_BYTES) break;

      let offset = 0;
      const magic = header.readUInt32BE(offset);   offset += 4;
      if (magic !== MAGIC) break;

      const lsn    = header.readUInt32BE(offset);  offset += 4;
      const txId   = header.readUInt32BE(offset);  offset += 4;
      const typeB  = header.readUInt8(offset);     offset += 1;
      const pageId = header.readUInt32BE(offset);  offset += 4;
      const dataLen= header.readUInt32BE(offset);  offset += 4;
      const storedCrc = header.readUInt32BE(offset);

      let data = Buffer.alloc(0);
      if (dataLen > 0) {
        if (fileOffset + HEADER_FIXED_BYTES + dataLen > fileSize) break;
        data = Buffer.alloc(dataLen);
        const { bytesRead: dr } = await handle.read(data, 0, dataLen, fileOffset + HEADER_FIXED_BYTES);
        if (dr !== dataLen) break;
      }

      const payloadForCrc = Buffer.concat([header.subarray(0, HEADER_FIXED_BYTES - 4), data]);
      const expectedCrc = crc32(payloadForCrc);
      if (storedCrc !== expectedCrc) break;

      records.push({
        lsn,
        txId,
        type: decodeType(typeB),
        ...(pageId !== 0 ? { pageId } : {}),
        ...(dataLen > 0 ? { data } : {}),
      });

      fileOffset += HEADER_FIXED_BYTES + dataLen;
    }

    return records;
  }
}
