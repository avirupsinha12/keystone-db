export type TokenKind =
  | "KEYWORD"
  | "IDENTIFIER"
  | "NUMBER"
  | "STRING"
  | "COMMA"
  | "SEMICOLON"
  | "LEFT_PAREN"
  | "RIGHT_PAREN"
  | "EQUALS"
  | "NOT_EQUALS"
  | "LESS_THAN"
  | "LESS_THAN_EQ"
  | "GREATER_THAN"
  | "GREATER_THAN_EQ"
  | "ASTERISK"
  | "DOT"
  | "EOF";

export const KEYWORDS = new Set([
  "SELECT", "FROM", "WHERE", "INSERT", "INTO", "VALUES",
  "UPDATE", "SET", "DELETE", "CREATE", "TABLE", "AND", "OR",
  "NOT", "NULL", "TRUE", "FALSE", "INTEGER", "TEXT", "REAL",
  "PRIMARY", "KEY", "LIMIT", "ORDER", "BY", "ASC", "DESC",
]);

export interface Token {
  kind: TokenKind;
  value: string;
  pos: number;
}

export class LexerError extends Error {
  constructor(message: string, public readonly pos: number) {
    super(`Lexer error at position ${pos}: ${message}`);
  }
}

export function tokenize(sql: string): Token[] {
  const tokens: Token[] = [];
  let pos = 0;

  while (pos < sql.length) {
    const ch = sql[pos]!;

    // Whitespace
    if (/\s/.test(ch)) {
      pos += 1;
      continue;
    }

    // Single-line comment
    if (sql.startsWith("--", pos)) {
      while (pos < sql.length && sql[pos] !== "\n") pos += 1;
      continue;
    }

    // String literal
    if (ch === "'") {
      const start = pos;
      pos += 1;
      let value = "";
      while (pos < sql.length) {
        const c = sql[pos]!;
        if (c === "'" && sql[pos + 1] === "'") {
          value += "'";
          pos += 2;
        } else if (c === "'") {
          pos += 1;
          break;
        } else {
          value += c;
          pos += 1;
        }
      }
      tokens.push({ kind: "STRING", value, pos: start });
      continue;
    }

    // Number literal
    if (/[0-9]/.test(ch) || (ch === "-" && /[0-9]/.test(sql[pos + 1] ?? ""))) {
      const start = pos;
      if (ch === "-") pos += 1;
      while (pos < sql.length && /[0-9]/.test(sql[pos]!)) pos += 1;
      if (pos < sql.length && sql[pos] === ".") {
        pos += 1;
        while (pos < sql.length && /[0-9]/.test(sql[pos]!)) pos += 1;
      }
      tokens.push({ kind: "NUMBER", value: sql.slice(start, pos), pos: start });
      continue;
    }

    // Identifier or keyword
    if (/[A-Za-z_]/.test(ch)) {
      const start = pos;
      while (pos < sql.length && /[A-Za-z0-9_]/.test(sql[pos]!)) pos += 1;
      const raw = sql.slice(start, pos);
      const upper = raw.toUpperCase();
      tokens.push({
        kind: KEYWORDS.has(upper) ? "KEYWORD" : "IDENTIFIER",
        value: upper,
        pos: start,
      });
      continue;
    }

    // Punctuation
    const punctStart = pos;
    if (ch === ",")  { tokens.push({ kind: "COMMA",        value: ",",  pos: punctStart }); pos += 1; continue; }
    if (ch === ";")  { tokens.push({ kind: "SEMICOLON",    value: ";",  pos: punctStart }); pos += 1; continue; }
    if (ch === "(")  { tokens.push({ kind: "LEFT_PAREN",   value: "(",  pos: punctStart }); pos += 1; continue; }
    if (ch === ")")  { tokens.push({ kind: "RIGHT_PAREN",  value: ")",  pos: punctStart }); pos += 1; continue; }
    if (ch === "*")  { tokens.push({ kind: "ASTERISK",     value: "*",  pos: punctStart }); pos += 1; continue; }
    if (ch === ".")  { tokens.push({ kind: "DOT",          value: ".",  pos: punctStart }); pos += 1; continue; }
    if (ch === "=")  { tokens.push({ kind: "EQUALS",       value: "=",  pos: punctStart }); pos += 1; continue; }
    if (ch === "<") {
      if (sql[pos + 1] === "=") { tokens.push({ kind: "LESS_THAN_EQ",    value: "<=", pos: punctStart }); pos += 2; }
      else if (sql[pos + 1] === ">") { tokens.push({ kind: "NOT_EQUALS", value: "<>", pos: punctStart }); pos += 2; }
      else { tokens.push({ kind: "LESS_THAN",    value: "<", pos: punctStart }); pos += 1; }
      continue;
    }
    if (ch === ">") {
      if (sql[pos + 1] === "=") { tokens.push({ kind: "GREATER_THAN_EQ", value: ">=", pos: punctStart }); pos += 2; }
      else { tokens.push({ kind: "GREATER_THAN", value: ">", pos: punctStart }); pos += 1; }
      continue;
    }
    if (ch === "!") {
      if (sql[pos + 1] === "=") { tokens.push({ kind: "NOT_EQUALS", value: "!=", pos: punctStart }); pos += 2; continue; }
    }

    throw new LexerError(`Unexpected character '${ch}'`, pos);
  }

  tokens.push({ kind: "EOF", value: "", pos });
  return tokens;
}
