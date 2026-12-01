#!/usr/bin/env node
// Parses every script in examples/ with `node --check`: a syntax error fails here, before anyone copies the example.
// Nothing is run and nothing touches the network. Their types (each starts with `// @ts-check`) are checked against the
// packed package by `npm run test:package`, which also runs the webhook server example on 127.0.0.1.
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../examples/", import.meta.url));
const scripts = readdirSync(dir)
  .filter((name) => name.endsWith(".mjs"))
  .sort();

if (scripts.length === 0) {
  console.error("examples:check: no .mjs file in examples/");
  process.exit(1);
}

let failed = 0;
for (const name of scripts) {
  try {
    execFileSync(process.execPath, ["--check", `${dir}${name}`], { stdio: "pipe" });
    console.log(`ok   examples/${name}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL examples/${name}\n${String(error.stderr ?? error)}`);
  }
}

if (failed > 0) process.exit(1);
console.log(`examples:check: ${scripts.length} scripts parse`);
