import test from "node:test";
import assert from "node:assert/strict";

import { BTree } from "../../src/storage/btree";

test("BTree insert/search across many keys", () => {
  const tree = new BTree<string>(3);

  for (let i = 1; i <= 200; i += 1) {
    tree.insert(i, `value-${i}`);
  }

  for (let i = 1; i <= 200; i += 1) {
    assert.equal(tree.search(i), `value-${i}`);
  }

  assert.equal(tree.search(999), undefined);
});

test("BTree updates existing key on duplicate insert", () => {
  const tree = new BTree<string>(2);

  tree.insert(10, "first");
  tree.insert(10, "second");

  assert.equal(tree.search(10), "second");
  assert.deepEqual(tree.toSortedArray(), [{ key: 10, value: "second" }]);
});

test("BTree delete removes keys and keeps sorted traversal", () => {
  const tree = new BTree<number>(3);

  const inserted: number[] = [];
  for (let i = 1; i <= 120; i += 1) {
    tree.insert(i, i * 10);
    inserted.push(i);
  }

  const toDelete = [1, 2, 3, 10, 25, 40, 60, 61, 62, 90, 120, 55, 56, 57];
  for (const key of toDelete) {
    tree.delete(key);
  }

  for (const key of toDelete) {
    assert.equal(tree.search(key), undefined);
  }

  const survivors = inserted.filter((k) => !toDelete.includes(k));
  for (const key of survivors) {
    assert.equal(tree.search(key), key * 10);
  }

  const sortedKeys = tree.toSortedArray().map((entry) => entry.key);
  assert.deepEqual(sortedKeys, [...survivors].sort((a, b) => a - b));
});
