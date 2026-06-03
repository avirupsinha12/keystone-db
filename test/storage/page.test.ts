import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

import { PAGE_SIZE, PageManager } from "../../src/storage/page";

test("PageManager allocates, writes, and reads 4KB pages", async () => {
  const dir = await mkdtemp(join(tmpdir(), "keystonedb-page-"));
  const dbPath = join(dir, "test.keystone");

  try {
    const manager = await PageManager.open(dbPath);

    const page0 = await manager.allocatePage();
    const page1 = await manager.allocatePage(Buffer.from("hello"));

    assert.equal(page0, 0);
    assert.equal(page1, 1);
    assert.equal(manager.pageCount, 2);

    const writable = Buffer.alloc(PAGE_SIZE, 0);
    writable.write("page-zero", 0, "utf8");
    await manager.writePage(0, writable);

    const readBack0 = await manager.readPage(0);
    const readBack1 = await manager.readPage(1);

    assert.equal(readBack0.subarray(0, 9).toString("utf8"), "page-zero");
    assert.equal(readBack1.subarray(0, 5).toString("utf8"), "hello");

    await manager.close();

    const reopened = await PageManager.open(dbPath);
    assert.equal(reopened.pageCount, 2);
    const persisted = await reopened.readPage(0);
    assert.equal(persisted.subarray(0, 9).toString("utf8"), "page-zero");
    await reopened.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("PageManager rejects invalid page writes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "keystonedb-page-"));
  const dbPath = join(dir, "test.keystone");

  try {
    const manager = await PageManager.open(dbPath);
    await manager.allocatePage();

    await assert.rejects(async () => {
      await manager.writePage(0, Buffer.alloc(PAGE_SIZE - 1));
    });

    await assert.rejects(async () => {
      await manager.readPage(99);
    });

    await manager.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
