#!/usr/bin/env node
import { startRepl } from "./repl";
import { createServer } from "./server/tcp";

const [,, command, ...args] = process.argv;

switch (command) {
  case "repl": {
    const dataDir = args[0] ?? "./data";
    void startRepl(dataDir);
    break;
  }

  case "serve": {
    const port = parseInt(args[0] ?? "5433", 10);
    const dataDir = args[1] ?? "./data";
    const server = createServer({ port, dataDir });
    server.on("listening", () => {
      console.log(`KeystoneDB TCP server listening on 127.0.0.1:${port} (data: ${dataDir})`);
    });
    server.on("error", (err) => {
      console.error("Server error:", err.message);
      process.exit(1);
    });
    break;
  }

  default:
    console.log("Usage:");
    console.log("  keystonedb repl [dataDir]           -- start interactive REPL");
    console.log("  keystonedb serve [port] [dataDir]   -- start TCP server");
    process.exit(0);
}

export * from "./storage/page";
export * from "./storage/btree";
export * from "./storage/wal";
export * from "./parser/lexer";
export * from "./parser/parser";
export * from "./engine/executor";
