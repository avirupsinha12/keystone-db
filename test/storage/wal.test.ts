import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

import { WAL } from "../../src/storage/wal";

test("WAL appends records, persists, and re-reads after reopen", async () => {
  const dir = await mkdtemp(join(tmpdir(), "keystonedb-wal-"));
  const walPath = join(dir, "test.wal");

  try {
    const wal = await WAL.open(walPath);
    assert.equal(wal.recordCount, 0);

    const lsn0 = await wal.append(1, "BEGIN");
    const lsn1 = await wal.append(1, "WRITE", 42, Buffer.from("page data"));
    const lsn2 = await wal.append(1, "COMMIT");

    assert.equal(lsn0, 0);
    assert.equal(lsn1, 1);
    assert.equal(lsn2, 2);
    assert.equal(wal.recordCount, 3);
    await wal.close();

    const wal2 = await WAL.open(walPath);
    assert.equal(wal2.recordCount, 3);
    await wal2.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("WAL recoverCommitted returns only WRITE records from committed txns", async () => {
  const dir = await mkdtemp(join(tmpdir(), "keystonedb-wal-"));
  const walPath = join(dir, "test.wal");

  try {
    const wal = await WAL.open(walPath);

    // tx 1: committed
    await wal.append(1, "BEGIN");
    await wal.append(1, "WRITE", 10, Buffer.from("data-A"));
    await wal.append(1, "COMMIT");

    // tx 2: aborted
    await wal.append(2, "BEGIN");
    await wal.append(2, "WRITE", 20, Buffer.from("data-B"));
    await wal.append(2, "ABORT");

    // tx 3: uncommitted (crash simulation)
    await wal.append(3, "BEGIN");
    await wal.append(3, "WRITE", 30, Buffer.from("data-C"));

    const recovered = wal.recoverCommitted();
    assert.equal(recovered.length, 1);
    assert.equal(recovered[0]!.txId, 1);
    assert.equal(recovered[0]!.pageId, 10);

    const uncommitted = wal.uncommittedTransactions();
    assert.ok(uncommitted.has(3));
    assert.equal(uncommitted.size, 1);

    await wal.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("WAL checkpoint truncates old records and retains newer ones", async () => {
  const dir = await mkdtemp(join(tmpdir(), "keystonedb-wal-"));
  const walPath = join(dir, "test.wal");

  try {
    const wal = await WAL.open(walPath);

    for (let i = 0; i < 5; i += 1) {
      await wal.append(i, "BEGIN");
      await wal.append(i, "WRITE", i);
      await wal.append(i, "COMMIT");
    }

    assert.equal(wal.recordCount, 15);

    // checkpoint up to lsn 8 — keeps lsn 9..14
    await wal.checkpoint(8);
    assert.equal(wal.recordCount, 6);

    await wal.close();

    const wal2 = await WAL.open(walPath);
    assert.equal(wal2.recordCount, 6);
    await wal2.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
