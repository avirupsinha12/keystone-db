import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { Executor } from "../../src/engine/executor";

async function setup(): Promise<{ exec: Executor; dir: string }> {
  const dir = await mkdtemp(join(tmpdir(), "keystonedb-exec-"));
  const exec = new Executor(dir);
  await exec.execute("CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, age INTEGER)");
  return { exec, dir };
}

test("Executor: CREATE TABLE, INSERT, SELECT *", async () => {
  const { exec, dir } = await setup();
  try {
    await exec.execute("INSERT INTO users (id, name, age) VALUES (1, 'Alice', 30)");
    await exec.execute("INSERT INTO users (id, name, age) VALUES (2, 'Bob', 25)");
    const result = await exec.execute("SELECT * FROM users");
    assert.equal(result.rows.length, 2);
    assert.equal(result.rows[0]!["NAME"], "Alice");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("Executor: SELECT with WHERE filter", async () => {
  const { exec, dir } = await setup();
  try {
    await exec.execute("INSERT INTO users (id, name, age) VALUES (1, 'Alice', 30)");
    await exec.execute("INSERT INTO users (id, name, age) VALUES (2, 'Bob', 17)");
    const result = await exec.execute("SELECT * FROM users WHERE age >= 18");
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0]!["NAME"], "Alice");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("Executor: UPDATE and verify", async () => {
  const { exec, dir } = await setup();
  try {
    await exec.execute("INSERT INTO users (id, name, age) VALUES (1, 'Alice', 30)");
    const upd = await exec.execute("UPDATE users SET age = 31 WHERE id = 1");
    assert.equal(upd.rowsAffected, 1);
    const result = await exec.execute("SELECT * FROM users WHERE id = 1");
    assert.equal(result.rows[0]!["AGE"], 31);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("Executor: DELETE with WHERE", async () => {
  const { exec, dir } = await setup();
  try {
    await exec.execute("INSERT INTO users (id, name, age) VALUES (1, 'Alice', 30)");
    await exec.execute("INSERT INTO users (id, name, age) VALUES (2, 'Bob', 25)");
    const del = await exec.execute("DELETE FROM users WHERE id = 2");
    assert.equal(del.rowsAffected, 1);
    const result = await exec.execute("SELECT * FROM users");
    assert.equal(result.rows.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("Executor: SELECT with ORDER BY and LIMIT", async () => {
  const { exec, dir } = await setup();
  try {
    for (let i = 10; i >= 1; i -= 1) {
      await exec.execute(`INSERT INTO users (id, name, age) VALUES (${i}, 'U${i}', ${i})`);
    }
    const result = await exec.execute("SELECT id FROM users ORDER BY id ASC LIMIT 3");
    assert.equal(result.rows.length, 3);
    assert.equal(result.rows[0]!["ID"], 1);
    assert.equal(result.rows[2]!["ID"], 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
