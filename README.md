# KeystoneDB

A lightweight relational database engine built from scratch in TypeScript/Node.js to learn core database internals.

## Step 1: Architecture Diagram (ASCII)

```text
+------------------------------ KeystoneDB -------------------------------+
|                                                                        |
|  Client (TCP / REPL)                                                   |
|   +----------------------+     +----------------------+                 |
|   | src/server/tcp.ts    |<--->| src/repl.ts          |                 |
|   +----------+-----------+     +----------+-----------+                 |
|              |                            |                             |
|              +------------+---------------+                             |
|                           v                                             |
|                 +-------------------------+                             |
|                 | src/engine/executor.ts  |                             |
|                 | - logical plan          |                             |
|                 | - basic optimizer       |                             |
|                 +-----------+-------------+                             |
|                             |                                           |
|                             v                                           |
|                +--------------------------+                             |
|                | src/parser/parser.ts     |                             |
|                | src/parser/lexer.ts      |                             |
|                +-----------+--------------+                             |
|                            |                                            |
|                            v                                            |
|     +---------------------------------------------------------------+   |
|     | src/storage                                                |   |
|     |  - page.ts  (4KB fixed pages over .keystone files)        |   |
|     |  - btree.ts (index/search/delete, O(log n))               |   |
|     |  - wal.ts   (write-ahead log + recovery)                  |   |
|     +-------------------------------+-------------------------------+   |
|                                     |                                   |
|                                     v                                   |
|                         Disk (.keystone + .wal)                         |
+------------------------------------------------------------------------+
```

## Step 1: Folder Structure

```text
keystonedb/
  package.json
  tsconfig.json
  README.md
  src/
    index.ts
    storage/
      page.ts
      btree.ts
      wal.ts
    parser/
      lexer.ts
      parser.ts
    engine/
      executor.ts
    server/
      tcp.ts
    repl.ts
  test/
    storage/
      page.test.ts
      btree.test.ts
```

## Development

```bash
npm install
npm run build
npm test
```
