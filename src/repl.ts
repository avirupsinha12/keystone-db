import * as readline from "node:readline";
import { Executor, ExecutorError } from "./engine/executor";
import { ParseError } from "./parser/parser";
import { LexerError } from "./parser/lexer";

const BANNER = `
╔══════════════════════════════════════════════════╗
║           KeystoneDB  0.1.0  REPL                ║
║  Type SQL queries ending with ;  |  .exit to quit ║
╚══════════════════════════════════════════════════╝
`;

function formatResult(result: Awaited<ReturnType<Executor["execute"]>>): string {
  if (result.rows.length === 0) {
    return result.message ?? `OK — ${result.rowsAffected} row(s) affected`;
  }

  const keys = Object.keys(result.rows[0]!);
  const colWidths = keys.map((k) =>
    Math.max(k.length, ...result.rows.map((r) => String(r[k] ?? "NULL").length)),
  );

  const sep = "+" + colWidths.map((w) => "-".repeat(w + 2)).join("+") + "+";
  const header = "|" + keys.map((k, i) => ` ${k.padEnd(colWidths[i]!)} `).join("|") + "|";
  const dataRows = result.rows.map(
    (row) => "|" + keys.map((k, i) => ` ${String(row[k] ?? "NULL").padEnd(colWidths[i]!)} `).join("|") + "|",
  );

  return [sep, header, sep, ...dataRows, sep, `${result.rows.length} row(s)`].join("\n");
}

export async function startRepl(dataDir: string): Promise<void> {
  const executor = new Executor(dataDir);

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
    prompt: "k-db> ",
  });

  console.log(BANNER);
  rl.prompt();

  let statementBuffer = "";

  rl.on("line", (line: string) => {
    const trimmed = line.trim();

    if (trimmed.toLowerCase() === ".exit" || trimmed.toLowerCase() === ".quit") {
      console.log("Bye!");
      rl.close();
      process.exit(0);
    }

    if (!trimmed) {
      rl.prompt();
      return;
    }

    statementBuffer += (statementBuffer ? " " : "") + trimmed;

    // Execute when statement ends with semicolon
    if (statementBuffer.endsWith(";")) {
      const sql = statementBuffer.slice(0, -1).trim();
      statementBuffer = "";

      executor.execute(sql).then((result) => {
        console.log(formatResult(result));
        rl.prompt();
      }).catch((err: unknown) => {
        const msg = err instanceof ExecutorError || err instanceof ParseError || err instanceof LexerError
          ? (err as Error).message
          : `Internal error: ${String(err)}`;
        console.error(`ERROR: ${msg}`);
        rl.prompt();
      });
    } else {
      // Multi-line mode
      rl.setPrompt("...  ");
      rl.prompt();
    }
  });

  rl.on("close", () => {
    if (statementBuffer.trim()) {
      console.warn("Warning: incomplete statement discarded");
    }
    process.exit(0);
  });
}
