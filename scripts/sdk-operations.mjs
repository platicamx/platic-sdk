#!/usr/bin/env node
// Writes the table of every HTTP operation the SDK sends, as JSON: [{ method, path, sdk, example }], one entry per
// operation, in the order of src/core/operations.ts. `method` and `path` come from the built SDK (run
// `npm run build` first); `sdk` and `example` from test/contract/sdk-operations.ts, where the examples are
// type-checked and run against a fake API by the tests.
//   node scripts/sdk-operations.mjs [out.json]     (without a path it prints the table)
import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadSdkOperations, operationsTable } from "./sdk-operations-lib.mjs";

const root = new URL("..", import.meta.url);
const built = new URL("dist/esm/core/operations.js", root);
if (!existsSync(built)) {
  console.error("dist/ is missing: run `npm run build` first");
  process.exit(1);
}
const { operations } = await import(built.href);
const table = operationsTable(operations, await loadSdkOperations(root));
const json = `${JSON.stringify(table, null, 2)}\n`;
const out = process.argv[2];
if (out) {
  writeFileSync(resolve(out), json);
  console.error(`${table.length} operations written to ${resolve(out)}`);
} else {
  process.stdout.write(json);
}
