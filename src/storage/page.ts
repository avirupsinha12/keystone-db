import { constants as fsConstants } from "node:fs";
import { mkdir, open, stat } from "node:fs/promises";
import { dirname } from "node:path";

export const PAGE_SIZE = 4096;

export type PageId = number;

export class PageManager {
  private constructor(
    private readonly filePath: string,
    private readonly handle: Awaited<ReturnType<typeof open>>,
    private pages: number,
  ) {}

  static async open(filePath: string): Promise<PageManager> {
    await mkdir(dirname(filePath), { recursive: true });

    let handle: Awaited<ReturnType<typeof open>>;
    try {
      handle = await open(filePath, fsConstants.O_RDWR);
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code !== "ENOENT") {
        throw error;
      }
      handle = await open(filePath, fsConstants.O_CREAT | fsConstants.O_RDWR);
    }

    const fileStats = await stat(filePath);
    if (fileStats.size % PAGE_SIZE !== 0) {
      await handle.close();
      throw new Error(
        `Corrupt storage file: size ${fileStats.size} is not aligned to ${PAGE_SIZE}-byte pages`,
      );
    }

    const pages = fileStats.size / PAGE_SIZE;
    return new PageManager(filePath, handle, pages);
  }

  get pageCount(): number {
    return this.pages;
  }

  get path(): string {
    return this.filePath;
  }

  async allocatePage(initialData?: Buffer): Promise<PageId> {
    if (initialData && initialData.length > PAGE_SIZE) {
      throw new Error(`Initial page data exceeds ${PAGE_SIZE} bytes`);
    }

    const pageId = this.pages;
    const buffer = Buffer.alloc(PAGE_SIZE, 0);
    if (initialData) {
      initialData.copy(buffer, 0);
    }

    await this.writeRaw(pageId, buffer);
    this.pages += 1;
    return pageId;
  }

  async readPage(pageId: PageId): Promise<Buffer> {
    this.assertValidPageId(pageId);

    const buffer = Buffer.alloc(PAGE_SIZE);
    const { bytesRead } = await this.handle.read(
      buffer,
      0,
      PAGE_SIZE,
      pageId * PAGE_SIZE,
    );

    if (bytesRead !== PAGE_SIZE) {
      throw new Error(`Short read for page ${pageId}: got ${bytesRead} bytes`);
    }

    return buffer;
  }

  async writePage(pageId: PageId, data: Buffer): Promise<void> {
    this.assertValidPageId(pageId);
    if (data.length !== PAGE_SIZE) {
      throw new Error(
        `Page write requires exactly ${PAGE_SIZE} bytes, got ${data.length}`,
      );
    }

    await this.writeRaw(pageId, data);
  }

  async sync(): Promise<void> {
    await this.handle.sync();
  }

  async close(): Promise<void> {
    await this.handle.close();
  }

  private assertValidPageId(pageId: PageId): void {
    if (!Number.isInteger(pageId) || pageId < 0 || pageId >= this.pages) {
      throw new Error(`Invalid pageId ${pageId}; pageCount=${this.pages}`);
    }
  }

  private async writeRaw(pageId: PageId, data: Buffer): Promise<void> {
    const { bytesWritten } = await this.handle.write(
      data,
      0,
      data.length,
      pageId * PAGE_SIZE,
    );

    if (bytesWritten !== data.length) {
      throw new Error(
        `Short write for page ${pageId}: wrote ${bytesWritten}/${data.length} bytes`,
      );
    }
  }
}
