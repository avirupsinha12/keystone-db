import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  type Statement,
  type ColumnDef,
  type LiteralValue,
  type WhereClause,
  type CompareOp,
  parse,
} from "../parser/parser";

// ─── Types ───────────────────────────────────────────────────────────────────

export type RowValue = number | string | boolean | null;
export type Row = Record<string, RowValue>;

interface TableMeta {
  name: string;
  columns: ColumnDef[];
}

interface TableData {
  meta: TableMeta;
  rows: Row[];
}

export interface QueryResult {
  rows: Row[];
  rowsAffected: number;
  message?: string;
}

// ─── Persistence helpers ──────────────────────────────────────────────────────

function tableFilePath(dataDir: string, tableName: string): string {
  return join(dataDir, `${tableName.toLowerCase()}.keystone.json`);
}

async function loadTable(dataDir: string, name: string): Promise<TableData> {
  const path = tableFilePath(dataDir, name);
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    if (e.code === "ENOENT") {
      throw new ExecutorError(`Table '${name}' does not exist`);
    }
    throw err;
  }
  return JSON.parse(raw) as TableData;
}

async function saveTable(dataDir: string, table: TableData): Promise<void> {
  await writeFile(tableFilePath(dataDir, table.meta.name), JSON.stringify(table, null, 2), "utf8");
}

// ─── Comparison engine ────────────────────────────────────────────────────────

export class ExecutorError extends Error {}

function compareLiteral(a: RowValue, op: CompareOp, literal: LiteralValue): boolean {
  const b: RowValue =
    literal.kind === "null"    ? null :
    literal.kind === "boolean" ? literal.value :
    literal.kind === "number"  ? literal.value :
    literal.value;

  if (a === null || b === null) {
    return op === "=" ? a === b : op === "<>" || op === "!=" ? a !== b : false;
  }

  switch (op) {
    case "=":  return a === b;
    case "<>":
    case "!=": return a !== b;
    case "<":  return a < b;
    case "<=": return a <= b;
    case ">":  return a > b;
    case ">=": return a >= b;
  }
}

function matchesWhere(row: Row, where: WhereClause): boolean {
  const colValue = row[where.column] ?? null;
  return compareLiteral(colValue, where.op, where.value);
}

// ─── Optimizer: trivial projection / filter pushdown hints ───────────────────

function projectRow(row: Row, columns: string[] | "*"): Row {
  if (columns === "*") return { ...row };
  const projected: Row = {};
  for (const col of columns) {
    projected[col] = row[col] ?? null;
  }
  return projected;
}

// ─── Executor ────────────────────────────────────────────────────────────────

export class Executor {
  constructor(private readonly dataDir: string) {}

  async execute(sql: string): Promise<QueryResult> {
    const stmt = parse(sql);
    return this.executeStatement(stmt);
  }

  async executeStatement(stmt: Statement): Promise<QueryResult> {
    switch (stmt.type) {
      case "CREATE_TABLE": return this.execCreateTable(stmt);
      case "INSERT":       return this.execInsert(stmt);
      case "SELECT":       return this.execSelect(stmt);
      case "UPDATE":       return this.execUpdate(stmt);
      case "DELETE":       return this.execDelete(stmt);
    }
  }

  private async execCreateTable(stmt: Extract<Statement, { type: "CREATE_TABLE" }>): Promise<QueryResult> {
    await mkdir(this.dataDir, { recursive: true });
    const path = tableFilePath(this.dataDir, stmt.table);

    try {
      await readFile(path, "utf8");
      throw new ExecutorError(`Table '${stmt.table}' already exists`);
    } catch (err) {
      const e = err as NodeJS.ErrnoException;
      if (e.code !== "ENOENT") throw err;
    }

    const table: TableData = {
      meta: { name: stmt.table, columns: stmt.columns },
      rows: [],
    };

    await saveTable(this.dataDir, table);
    return { rows: [], rowsAffected: 0, message: `Table '${stmt.table}' created` };
  }

  private async execInsert(stmt: Extract<Statement, { type: "INSERT" }>): Promise<QueryResult> {
    const table = await loadTable(this.dataDir, stmt.table);

    if (stmt.columns.length !== stmt.values.length) {
      throw new ExecutorError(
        `Column/value count mismatch: ${stmt.columns.length} columns, ${stmt.values.length} values`,
      );
    }

    const row: Row = {};
    for (let i = 0; i < stmt.columns.length; i += 1) {
      const col = stmt.columns[i]!;
      const val = stmt.values[i]!;
      row[col] = val.kind === "null" ? null : val.kind === "boolean" ? val.value : val.value;
    }

    // Validate column names
    const knownCols = new Set(table.meta.columns.map((c) => c.name));
    for (const col of stmt.columns) {
      if (!knownCols.has(col)) {
        throw new ExecutorError(`Unknown column '${col}' in table '${stmt.table}'`);
      }
    }

    table.rows.push(row);
    await saveTable(this.dataDir, table);
    return { rows: [], rowsAffected: 1 };
  }

  private async execSelect(stmt: Extract<Statement, { type: "SELECT" }>): Promise<QueryResult> {
    const table = await loadTable(this.dataDir, stmt.table);

    let rows = table.rows;

    // Filter
    if (stmt.where) {
      const where = stmt.where;
      rows = rows.filter((r) => matchesWhere(r, where));
    }

    // Order
    if (stmt.orderBy) {
      const { column, direction } = stmt.orderBy;
      rows = [...rows].sort((a, b) => {
        const av = a[column] ?? null;
        const bv = b[column] ?? null;
        if (av === null && bv === null) return 0;
        if (av === null) return 1;
        if (bv === null) return -1;
        const cmp = av < bv ? -1 : av > bv ? 1 : 0;
        return direction === "DESC" ? -cmp : cmp;
      });
    }

    // Limit
    if (stmt.limit !== undefined) {
      rows = rows.slice(0, stmt.limit);
    }

    // Projection
    const projected = rows.map((r) => projectRow(r, stmt.columns));

    return { rows: projected, rowsAffected: projected.length };
  }

  private async execUpdate(stmt: Extract<Statement, { type: "UPDATE" }>): Promise<QueryResult> {
    const table = await loadTable(this.dataDir, stmt.table);
    let affected = 0;

    for (const row of table.rows) {
      if (stmt.where && !matchesWhere(row, stmt.where)) continue;
      for (const { column, value } of stmt.assignments) {
        row[column] = value.kind === "null" ? null : value.kind === "boolean" ? value.value : value.value;
      }
      affected += 1;
    }

    await saveTable(this.dataDir, table);
    return { rows: [], rowsAffected: affected };
  }

  private async execDelete(stmt: Extract<Statement, { type: "DELETE" }>): Promise<QueryResult> {
    const table = await loadTable(this.dataDir, stmt.table);
    const before = table.rows.length;

    if (stmt.where) {
      const where = stmt.where;
      table.rows = table.rows.filter((r) => !matchesWhere(r, where));
    } else {
      table.rows = [];
    }

    const affected = before - table.rows.length;
    await saveTable(this.dataDir, table);
    return { rows: [], rowsAffected: affected };
  }
}
