import test from "node:test";
import assert from "node:assert/strict";
import { tokenize } from "../../src/parser/lexer";
import { parse } from "../../src/parser/parser";

test("lexer: tokenises SELECT * FROM users", () => {
  const toks = tokenize("SELECT * FROM users");
  assert.equal(toks[0]!.kind, "KEYWORD");
  assert.equal(toks[0]!.value, "SELECT");
  assert.equal(toks[1]!.kind, "ASTERISK");
  assert.equal(toks[2]!.kind, "KEYWORD");
  assert.equal(toks[3]!.kind, "IDENTIFIER");
  assert.equal(toks[3]!.value, "USERS");
});

test("parser: SELECT * FROM table", () => {
  const ast = parse("SELECT * FROM users");
  assert.equal(ast.type, "SELECT");
  if (ast.type !== "SELECT") throw new Error("unexpected");
  assert.equal(ast.table, "USERS");
  assert.equal(ast.columns, "*");
});

test("parser: SELECT with WHERE clause", () => {
  const ast = parse("SELECT id, name FROM users WHERE age > 18");
  assert.equal(ast.type, "SELECT");
  if (ast.type !== "SELECT") throw new Error("unexpected");
  assert.deepEqual(ast.columns, ["ID", "NAME"]);
  assert.equal(ast.where?.column, "AGE");
  assert.equal(ast.where?.op, ">");
});

test("parser: INSERT INTO with columns and values", () => {
  const ast = parse("INSERT INTO users (id, name) VALUES (1, 'Alice')");
  assert.equal(ast.type, "INSERT");
  if (ast.type !== "INSERT") throw new Error("unexpected");
  assert.deepEqual(ast.columns, ["ID", "NAME"]);
  assert.equal(ast.values[0]!.kind, "number");
  assert.equal(ast.values[1]!.kind, "string");
});

test("parser: UPDATE with SET and WHERE", () => {
  const ast = parse("UPDATE users SET name = 'Bob' WHERE id = 1");
  assert.equal(ast.type, "UPDATE");
  if (ast.type !== "UPDATE") throw new Error("unexpected");
  assert.equal(ast.assignments[0]!.column, "NAME");
  assert.equal(ast.where?.column, "ID");
});

test("parser: DELETE FROM with WHERE", () => {
  const ast = parse("DELETE FROM users WHERE id = 42");
  assert.equal(ast.type, "DELETE");
  if (ast.type !== "DELETE") throw new Error("unexpected");
  assert.equal(ast.where?.column, "ID");
  assert.equal(ast.where?.value?.kind, "number");
});

test("parser: CREATE TABLE with column types and PRIMARY KEY", () => {
  const ast = parse(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY,
      name TEXT,
      score REAL
    )
  `);
  assert.equal(ast.type, "CREATE_TABLE");
  if (ast.type !== "CREATE_TABLE") throw new Error("unexpected");
  assert.equal(ast.table, "USERS");
  assert.equal(ast.columns.length, 3);
  assert.equal(ast.columns[0]!.primaryKey, true);
  assert.equal(ast.columns[0]!.type, "INTEGER");
  assert.equal(ast.columns[1]!.type, "TEXT");
  assert.equal(ast.columns[2]!.type, "REAL");
});

test("parser: SELECT with LIMIT and ORDER BY DESC", () => {
  const ast = parse("SELECT id FROM logs ORDER BY id DESC LIMIT 10");
  assert.equal(ast.type, "SELECT");
  if (ast.type !== "SELECT") throw new Error("unexpected");
  assert.equal(ast.orderBy?.direction, "DESC");
  assert.equal(ast.limit, 10);
});
