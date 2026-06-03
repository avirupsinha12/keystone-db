import { type Token, type TokenKind, tokenize } from "./lexer";

// ─── AST Node Types ──────────────────────────────────────────────────────────

export type ColumnType = "INTEGER" | "TEXT" | "REAL";

export interface ColumnDef {
  name: string;
  type: ColumnType;
  primaryKey: boolean;
}

export type LiteralValue =
  | { kind: "number"; value: number }
  | { kind: "string"; value: string }
  | { kind: "null" }
  | { kind: "boolean"; value: boolean };

export type CompareOp = "=" | "<>" | "!=" | "<" | "<=" | ">" | ">=";

export interface Condition {
  column: string;
  op: CompareOp;
  value: LiteralValue;
}

export type WhereClause = Condition;  // extensible later to AND/OR trees

export interface SelectStatement {
  type: "SELECT";
  columns: string[] | "*";
  table: string;
  where?: WhereClause;
  orderBy?: { column: string; direction: "ASC" | "DESC" };
  limit?: number;
}

export interface InsertStatement {
  type: "INSERT";
  table: string;
  columns: string[];
  values: LiteralValue[];
}

export interface UpdateStatement {
  type: "UPDATE";
  table: string;
  assignments: Array<{ column: string; value: LiteralValue }>;
  where?: WhereClause;
}

export interface DeleteStatement {
  type: "DELETE";
  table: string;
  where?: WhereClause;
}

export interface CreateTableStatement {
  type: "CREATE_TABLE";
  table: string;
  columns: ColumnDef[];
}

export type Statement =
  | SelectStatement
  | InsertStatement
  | UpdateStatement
  | DeleteStatement
  | CreateTableStatement;

// ─── Parser ──────────────────────────────────────────────────────────────────

export class ParseError extends Error {
  constructor(message: string, public readonly pos: number) {
    super(`Parse error at position ${pos}: ${message}`);
  }
}

class Parser {
  private pos = 0;
  private readonly tokens: Token[];

  constructor(sql: string) {
    this.tokens = tokenize(sql);
  }

  parse(): Statement {
    const stmt = this.parseStatement();
    this.eatOptional("SEMICOLON");
    this.expect("EOF");
    return stmt;
  }

  private current(): Token {
    return this.tokens[this.pos] ?? { kind: "EOF", value: "", pos: -1 };
  }

  private advance(): Token {
    const tok = this.current();
    this.pos += 1;
    return tok;
  }

  private expect(kind: TokenKind, value?: string): Token {
    const tok = this.current();
    if (tok.kind !== kind) {
      throw new ParseError(
        `Expected token ${kind}${value ? ` (${value})` : ""}, got ${tok.kind} (${tok.value})`,
        tok.pos,
      );
    }
    if (value !== undefined && tok.value !== value) {
      throw new ParseError(
        `Expected value '${value}', got '${tok.value}'`,
        tok.pos,
      );
    }
    return this.advance();
  }

  private eatOptional(kind: TokenKind, value?: string): boolean {
    const tok = this.current();
    if (tok.kind === kind && (value === undefined || tok.value === value)) {
      this.advance();
      return true;
    }
    return false;
  }

  private peek(kind: TokenKind, value?: string): boolean {
    const tok = this.current();
    return tok.kind === kind && (value === undefined || tok.value === value);
  }

  private parseStatement(): Statement {
    const tok = this.current();
    if (tok.kind !== "KEYWORD") {
      throw new ParseError(`Expected a SQL keyword, got '${tok.value}'`, tok.pos);
    }

    switch (tok.value) {
      case "SELECT": return this.parseSelect();
      case "INSERT": return this.parseInsert();
      case "UPDATE": return this.parseUpdate();
      case "DELETE": return this.parseDelete();
      case "CREATE": return this.parseCreate();
      default: throw new ParseError(`Unknown statement keyword '${tok.value}'`, tok.pos);
    }
  }

  private parseSelect(): SelectStatement {
    this.expect("KEYWORD", "SELECT");

    let columns: string[] | "*";
    if (this.eatOptional("ASTERISK")) {
      columns = "*";
    } else {
      columns = this.parseIdentifierList();
    }

    this.expect("KEYWORD", "FROM");
    const table = this.expect("IDENTIFIER").value;

    let where: WhereClause | undefined;
    if (this.eatOptional("KEYWORD", "WHERE")) {
      where = this.parseCondition();
    }

    let orderBy: SelectStatement["orderBy"];
    if (this.eatOptional("KEYWORD", "ORDER")) {
      this.expect("KEYWORD", "BY");
      const column = this.expect("IDENTIFIER").value;
      let direction: "ASC" | "DESC" = "ASC";
      if (this.eatOptional("KEYWORD", "DESC")) direction = "DESC";
      else this.eatOptional("KEYWORD", "ASC");
      orderBy = { column, direction };
    }

    let limit: number | undefined;
    if (this.eatOptional("KEYWORD", "LIMIT")) {
      const numTok = this.expect("NUMBER");
      limit = parseInt(numTok.value, 10);
    }

    return {
      type: "SELECT",
      columns,
      table,
      ...(where !== undefined ? { where } : {}),
      ...(orderBy !== undefined ? { orderBy } : {}),
      ...(limit !== undefined ? { limit } : {}),
    };
  }

  private parseInsert(): InsertStatement {
    this.expect("KEYWORD", "INSERT");
    this.expect("KEYWORD", "INTO");
    const table = this.expect("IDENTIFIER").value;

    this.expect("LEFT_PAREN");
    const columns = this.parseIdentifierList();
    this.expect("RIGHT_PAREN");

    this.expect("KEYWORD", "VALUES");

    this.expect("LEFT_PAREN");
    const values = this.parseLiteralList();
    this.expect("RIGHT_PAREN");

    return { type: "INSERT", table, columns, values };
  }

  private parseUpdate(): UpdateStatement {
    this.expect("KEYWORD", "UPDATE");
    const table = this.expect("IDENTIFIER").value;
    this.expect("KEYWORD", "SET");

    const assignments: UpdateStatement["assignments"] = [];

    do {
      const column = this.expect("IDENTIFIER").value;
      this.expect("EQUALS");
      const value = this.parseLiteral();
      assignments.push({ column, value });
    } while (this.eatOptional("COMMA"));

    let where: WhereClause | undefined;
    if (this.eatOptional("KEYWORD", "WHERE")) {
      where = this.parseCondition();
    }

    return {
      type: "UPDATE",
      table,
      assignments,
      ...(where !== undefined ? { where } : {}),
    };
  }

  private parseDelete(): DeleteStatement {
    this.expect("KEYWORD", "DELETE");
    this.expect("KEYWORD", "FROM");
    const table = this.expect("IDENTIFIER").value;

    let where: WhereClause | undefined;
    if (this.eatOptional("KEYWORD", "WHERE")) {
      where = this.parseCondition();
    }

    return {
      type: "DELETE",
      table,
      ...(where !== undefined ? { where } : {}),
    };
  }

  private parseCreate(): CreateTableStatement {
    this.expect("KEYWORD", "CREATE");
    this.expect("KEYWORD", "TABLE");
    const table = this.expect("IDENTIFIER").value;

    this.expect("LEFT_PAREN");
    const columns: ColumnDef[] = [];

    do {
      const name = this.expect("IDENTIFIER").value;
      const typeTok = this.expect("KEYWORD");
      if (!["INTEGER", "TEXT", "REAL"].includes(typeTok.value)) {
        throw new ParseError(`Unknown column type '${typeTok.value}'`, typeTok.pos);
      }
      const colType = typeTok.value as ColumnType;
      let primaryKey = false;
      if (this.peek("KEYWORD", "PRIMARY")) {
        this.advance();
        this.expect("KEYWORD", "KEY");
        primaryKey = true;
      }
      columns.push({ name, type: colType, primaryKey });
    } while (this.eatOptional("COMMA"));

    this.expect("RIGHT_PAREN");

    return { type: "CREATE_TABLE", table, columns };
  }

  private parseIdentifierList(): string[] {
    const names: string[] = [];
    do {
      names.push(this.expect("IDENTIFIER").value);
    } while (this.eatOptional("COMMA"));
    return names;
  }

  private parseLiteralList(): LiteralValue[] {
    const vals: LiteralValue[] = [];
    do {
      vals.push(this.parseLiteral());
    } while (this.eatOptional("COMMA"));
    return vals;
  }

  private parseLiteral(): LiteralValue {
    const tok = this.current();

    if (tok.kind === "NUMBER") {
      this.advance();
      return { kind: "number", value: parseFloat(tok.value) };
    }

    if (tok.kind === "STRING") {
      this.advance();
      return { kind: "string", value: tok.value };
    }

    if (tok.kind === "KEYWORD" && tok.value === "NULL") {
      this.advance();
      return { kind: "null" };
    }

    if (tok.kind === "KEYWORD" && tok.value === "TRUE") {
      this.advance();
      return { kind: "boolean", value: true };
    }

    if (tok.kind === "KEYWORD" && tok.value === "FALSE") {
      this.advance();
      return { kind: "boolean", value: false };
    }

    throw new ParseError(`Expected a literal value, got ${tok.kind} (${tok.value})`, tok.pos);
  }

  private parseCondition(): Condition {
    const column = this.expect("IDENTIFIER").value;
    const opTok = this.advance();
    const validOps: CompareOp[] = ["=", "<>", "!=", "<", "<=", ">", ">="];
    if (!validOps.includes(opTok.value as CompareOp)) {
      throw new ParseError(`Expected comparison operator, got '${opTok.value}'`, opTok.pos);
    }
    const value = this.parseLiteral();
    return { column, op: opTok.value as CompareOp, value };
  }
}

export function parse(sql: string): Statement {
  return new Parser(sql).parse();
}
