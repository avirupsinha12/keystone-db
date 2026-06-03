import * as net from "node:net";
import { Executor, ExecutorError } from "../engine/executor";
import { ParseError } from "../parser/parser";
import { LexerError } from "../parser/lexer";

export interface ServerOptions {
  port: number;
  host?: string;
  dataDir: string;
}

const BANNER = "KeystoneDB 0.1.0\nReady — send SQL terminated by ';\\n'\n";

function formatResult(result: Awaited<ReturnType<Executor["execute"]>>): string {
  if (result.rows.length === 0) {
    const msg = result.message ?? `OK — ${result.rowsAffected} row(s) affected`;
    return `${msg}\n`;
  }

  const keys = Object.keys(result.rows[0]!);
  const colWidths = keys.map((k) =>
    Math.max(
      k.length,
      ...result.rows.map((r) => String(r[k] ?? "NULL").length),
    ),
  );

  const sep = colWidths.map((w) => "-".repeat(w + 2)).join("+");
  const header = keys.map((k, i) => ` ${k.padEnd(colWidths[i]!)} `).join("|");
  const dataRows = result.rows.map((row) =>
    keys.map((k, i) => ` ${String(row[k] ?? "NULL").padEnd(colWidths[i]!)} `).join("|"),
  );

  return [header, sep, ...dataRows, "", `${result.rows.length} row(s)\n`].join("\n");
}

export function createServer(opts: ServerOptions): net.Server {
  const executor = new Executor(opts.dataDir);

  const server = net.createServer((socket) => {
    socket.write(BANNER);
    socket.write("db> ");

    let buffer = "";

    socket.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");

      let newlineIndex: number;
      while ((newlineIndex = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newlineIndex).trimEnd();
        buffer = buffer.slice(newlineIndex + 1);

        if (!line) {
          socket.write("db> ");
          continue;
        }

        if (line.toLowerCase() === "quit" || line.toLowerCase() === "exit") {
          socket.write("Bye!\n");
          socket.end();
          return;
        }

        const sql = line.endsWith(";") ? line.slice(0, -1) : line;

        executor.execute(sql).then((result) => {
          socket.write(formatResult(result));
          socket.write("db> ");
        }).catch((err: unknown) => {
          const message = err instanceof ExecutorError || err instanceof ParseError || err instanceof LexerError
            ? (err as Error).message
            : `Internal error: ${String(err)}`;
          socket.write(`ERROR: ${message}\n`);
          socket.write("db> ");
        });
      }
    });

    socket.on("error", (err) => {
      // Client disconnected or reset — swallow gracefully
      if ((err as NodeJS.ErrnoException).code !== "ECONNRESET") {
        console.error("Socket error:", err.message);
      }
    });
  });

  server.listen(opts.port, opts.host ?? "127.0.0.1");
  return server;
}
