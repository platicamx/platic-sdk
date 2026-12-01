// Reads test/contract/sdk-operations.ts (the SDK method and a type-checked example of every HTTP operation) and
// turns each example function into the code of its body. Shared by scripts/sdk-operations.mjs, which writes the
// table, and test/contract/sdk-operations.test.ts, which runs that very code.
import { readFileSync } from "node:fs";
import ts from "typescript";

const SOURCE = "test/contract/sdk-operations.ts";

/** `{ [operationId]: { sdk, example } }` with `example` as code. */
export async function loadSdkOperations(root) {
  const source = readFileSync(new URL(SOURCE, root), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  if (/^\s*import\s(?!type\b)/m.test(js)) throw new Error(`${SOURCE} must only import types`);
  const { sdkOperations } = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
  return Object.fromEntries(Object.entries(sdkOperations).map(([id, { sdk, example }]) => [id, { sdk, example: bodyOf(id, example) }]));
}

/** The statements of `async (platic) => { ... }`, without the indentation of the function. */
function bodyOf(id, fn) {
  const text = fn.toString();
  const open = text.indexOf("{", text.indexOf("=>"));
  const close = text.lastIndexOf("}");
  if (!/^async\s*\(?\s*platic\s*\)?\s*=>/.test(text) || open < 0 || close <= open) throw new Error(`${id}: the example is not async (platic) => { ... }`);
  const lines = text.slice(open + 1, close).split("\n");
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const indent = Math.min(...lines.filter((line) => line.trim()).map((line) => line.match(/^ */)[0].length));
  // The TypeScript printer indents by four; the table uses two, like the README.
  return lines
    .map((line) => line.slice(indent))
    .map((line) => line.replace(/^( {4})+/, (spaces) => " ".repeat(spaces.length / 2)))
    .join("\n")
    .trim();
}

/** One entry per operation, in the order of `operations`: `{ method, path, sdk, example }`. */
export function operationsTable(operations, sdkOperations) {
  const missing = Object.keys(operations).filter((id) => !(id in sdkOperations));
  const extra = Object.keys(sdkOperations).filter((id) => !(id in operations));
  if (missing.length || extra.length) throw new Error(`sdk-operations: missing ${missing.join(", ") || "none"}; unknown ${extra.join(", ") || "none"}`);
  return Object.entries(operations).map(([id, op]) => ({ method: op.method, path: op.path, sdk: sdkOperations[id].sdk, example: sdkOperations[id].example }));
}
