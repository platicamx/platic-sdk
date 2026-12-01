#!/usr/bin/env node
// The packed SDK used from a project outside this checkout:
//   1. `npm pack` of the current build, and a check of what the tarball carries and leaves out;
//   2. a new project in the system's temporary folder that installs only that tarball;
//   3. ESM `import` and CommonJS `require`, each sending a real request to a local HTTP server;
//   4. TypeScript checks of a typed consumer, for both module systems, and of every example (checkJs);
//   5. the webhook server example, run on 127.0.0.1: a signed delivery is accepted, an unsigned or altered one refused.
// Run `npm run build` first. Nothing here reaches the network except npm installing TypeScript in that project.
import { execFileSync, spawn } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const npm = (args, cwd) => execFileSync("npm", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const node = (args, cwd) => execFileSync(process.execPath, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const check = (ok, message) => {
  if (!ok) {
    console.error(`pack-and-use: ${message}`);
    process.exit(1);
  }
  console.log(`pack-and-use: ok  ${message}`);
};

// 1. The tarball.
const packDir = mkdtempSync(join(tmpdir(), "platic-sdk-pack-"));
const [packed] = JSON.parse(npm(["pack", "--json", "--pack-destination", packDir], root));
const tarball = join(packDir, packed.filename);
const files = packed.files.map((file) => file.path).sort();
const sha256 = createHash("sha256").update(readFileSync(tarball)).digest("hex");
console.log(`pack-and-use: ${packed.filename}, ${packed.size} bytes, ${files.length} files, sha256 ${sha256}`);
for (const needed of [
  "package.json",
  "README.md",
  "CHANGELOG.md",
  "LICENSE",
  "openapi/agents-v1.json",
  "openapi/files-v1.json",
  "openapi/support-v1.json",
  "openapi/conversations-v2.json",
  "dist/esm/index.js",
  "dist/esm/index.d.ts",
  "dist/cjs/index.js",
  "dist/cjs/index.d.ts",
  "dist/cjs/package.json",
]) {
  check(files.includes(needed), `the tarball carries ${needed}`);
}
const leaked = files.filter((file) => /^(src|test|scripts|examples|node_modules)\/|^\.npmrc$|^\.env|^tsconfig|\.tgz$|^vitest/.test(file));
check(leaked.length === 0, `the tarball carries no sources, tests, scripts, configs or credentials${leaked.length ? `: ${leaked.join(", ")}` : ""}`);
check(packed.name === pkg.name && packed.version === pkg.version, `name and version ${pkg.name}@${pkg.version}`);

// 2. A project outside the checkout that only knows the tarball.
const consumer = realpathSync(mkdtempSync(join(tmpdir(), "platic-sdk-consumer-")));
writeFileSync(join(consumer, "package.json"), JSON.stringify({ name: "platic-sdk-consumer", private: true, type: "module" }, null, 2));
npm(["install", "--no-audit", "--no-fund", "--ignore-scripts", tarball], consumer);
npm(["install", "--no-audit", "--no-fund", "--ignore-scripts", "-D", "-E", "typescript@5.9.3", "@types/node@22.19.1"], consumer);
const resolved = node(["-e", "console.log(require.resolve('platic-sdk'))"], consumer).trim();
check(resolved.startsWith(consumer + "/") && !resolved.startsWith(realpathSync(root)), `platic-sdk resolves inside the consumer (${resolved.slice(consumer.length)})`);
const installed = JSON.parse(readFileSync(join(consumer, "node_modules/platic-sdk/package.json"), "utf8"));
check(installed.version === pkg.version && !installed.dependencies, "installed with no runtime dependencies");

// 3. ESM and CommonJS, each against a local server that answers like the API.
const server = `
import { createServer } from "node:http";
export function serve() {
  return new Promise((resolve) => {
    const seen = [];
    const server = createServer((req, res) => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, ua: req.headers["user-agent"], key: req.headers["idempotency-key"] ?? null, ifMatch: req.headers["if-match"] ?? null });
      if (req.method === "GET") res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ status: "success", data: { id: "a1" } }));
      else res.writeHead(409, { "content-type": "application/json" }).end(JSON.stringify({ code: 409, error: "Conflict", details: { code: "CONFLICT", message: "The resource changed while it was being saved; try again" } }));
    }).listen(0, "127.0.0.1", () => resolve({ base: "http://127.0.0.1:" + server.address().port, seen, close: () => server.close() }));
  });
}
`;
writeFileSync(join(consumer, "server.mjs"), server);
writeFileSync(
  join(consumer, "esm.mjs"),
  `import { ConflictError, Platic, SDK_VERSION } from "platic-sdk";
import { serve } from "./server.mjs";
const s = await serve();
const platic = new Platic({ apiKey: "pl_key_x_y", baseUrl: s.base });
const agent = await platic.agents.get("a1");
const error = await platic.agents.draft.update("a1", { instructions: "x" }).catch((e) => e);
s.close();
console.log(JSON.stringify({ id: agent.id, version: SDK_VERSION, conflict: error instanceof ConflictError && error.code, seen: s.seen }));
`,
);
writeFileSync(
  join(consumer, "cjs.cjs"),
  `const { ConflictError, Platic, SDK_VERSION } = require("platic-sdk");
(async () => {
  const { serve } = await import("./server.mjs");
  const s = await serve();
  const platic = new Platic({ apiKey: "pl_key_x_y", baseUrl: s.base });
  const agent = await platic.agents.get("a1");
  const error = await platic.agents.publish("a1", { versionId: "v2" }).catch((e) => e);
  s.close();
  console.log(JSON.stringify({ id: agent.id, version: SDK_VERSION, conflict: error instanceof ConflictError && error.code, seen: s.seen }));
})();
`,
);
for (const file of ["esm.mjs", "cjs.cjs"]) {
  const out = JSON.parse(node([file], consumer));
  check(out.id === "a1" && out.version === pkg.version && out.conflict === "CONFLICT", `${file}: answer, version and a visible 409`);
  check(
    out.seen.every((r) => r.auth === "Bearer pl_key_x_y" && r.ua === `platic-sdk/${pkg.version}` && r.ifMatch === null),
    `${file}: Authorization and User-Agent on every request, never If-Match`,
  );
  check(out.seen[0].key === null && out.seen[1].key?.startsWith("platic-sdk-"), `${file}: only the change carried the internal retry key`);
  check(out.seen.length === 2, `${file}: the 409 was not retried`);
}

// 4. Types, for an ESM and a CommonJS consumer, and the example with checkJs.
writeFileSync(
  join(consumer, "typed.ts"),
  `import { ConflictError, Platic, type AgentResource, type CallOptions, type CurrentPublication, type FileJob, type FileLink } from "platic-sdk";
export async function ship(platic: Platic, agent: AgentResource): Promise<CurrentPublication> {
  const options: CallOptions = { timeoutMs: 10_000 };
  try {
    await platic.agents.draft.update(agent.id, { instructions: "x" }, options);
    return await platic.agents.publish(agent.id);
  } catch (error) {
    if (error instanceof ConflictError) console.log(error.code);
    throw error;
  }
}
// @ts-expect-error there is no If-Match to send
export const guarded = (platic: Platic) => platic.agents.draft.update("a1", { instructions: "x" }, { ifMatch: '"draft-1"' });
// @ts-expect-error the retry key is internal
export const keyed = (platic: Platic) => platic.agents.create({ name: "x" }, { idempotencyKey: "job-42" });
export async function learn(platic: Platic, agentId: string): Promise<FileJob> {
  const page = await platic.files.createUrl({ url: "https://example.com/precios", refresh: { intervalHours: 24 } });
  const done = await platic.files.waitForJob(page.fileId, page.uploadId, { timeoutMs: 60_000 });
  const link: FileLink = await platic.agents.files.connect(agentId, page.fileId);
  await platic.agents.files.schedule(agentId, link.fileId, { pauseAt: new Date() });
  return done;
}
// @ts-expect-error refresh takes one of the library's intervals
export const everyHour = (platic: Platic) => platic.files.createUrl({ url: "https://example.com", refresh: { intervalHours: 1 } });
export async function wire(platic: Platic, agentId: string) {
  const secret = await platic.secrets.create({ name: "Pedidos", kind: "api_key", value: "synthetic" });
  const api = await platic.tools.apis.create({ name: "Pedidos", description: "Busca un pedido por número", secrets: { "auth.token": secret.id } });
  const { toolId } = await platic.tools.apis.enable(api.id);
  await platic.agents.tools.connect(agentId, toolId);
  return platic.webhooks.list();
}
`,
);
writeFileSync(join(consumer, "typed.cts"), `import { Platic } from "platic-sdk";\nexport const make = (apiKey: string) => new Platic({ apiKey });\n`);
copyFileSync(join(root, "examples/edit-publish-restore-rollback.mjs"), join(consumer, "flow.mjs"));
const tsc = join(consumer, "node_modules/.bin/tsc");
const common = ["--noEmit", "--strict", "--skipLibCheck", "false", "--types", "node", "--target", "ES2022"];
execFileSync(tsc, [...common, "--module", "nodenext", "--moduleResolution", "nodenext", "typed.ts", "typed.cts"], { cwd: consumer, stdio: "inherit" });
check(true, "TypeScript: ESM (typed.ts) and CommonJS (typed.cts) consumers, NodeNext, strict, with the SDK's declarations checked");
execFileSync(tsc, [...common, "--module", "nodenext", "--moduleResolution", "nodenext", "--allowJs", "--checkJs", "flow.mjs"], { cwd: consumer, stdio: "inherit" });
check(true, "TypeScript: the example flow.mjs with checkJs");
mkdirSync(join(consumer, "examples"));
const examples = readdirSync(join(root, "examples")).filter((name) => name.endsWith(".mjs"));
for (const name of examples) copyFileSync(join(root, "examples", name), join(consumer, "examples", name));
execFileSync(tsc, [...common, "--module", "nodenext", "--moduleResolution", "nodenext", "--allowJs", "--checkJs", ...examples.map((name) => `examples/${name}`)], {
  cwd: consumer,
  stdio: "inherit",
});
check(examples.length >= 7, `TypeScript: every example with checkJs (${examples.join(", ")})`);

// 5. The webhook server example on 127.0.0.1, with a made-up secret.
const webhookSecret = "whsec_pack_and_use_only";
const webhook = spawn(process.execPath, ["examples/webhook-server.mjs"], {
  cwd: consumer,
  env: { PATH: process.env.PATH, PLATIC_WEBHOOK_SECRET: webhookSecret, PORT: "0", HOST: "127.0.0.1" },
  stdio: ["ignore", "pipe", "pipe"],
});
let webhookOutput = "";
webhook.stdout.on("data", (chunk) => (webhookOutput += chunk));
webhook.stderr.on("data", (chunk) => (webhookOutput += chunk));
try {
  const webhookUrl = await new Promise((resolve, reject) => {
    const started = Date.now();
    const poll = setInterval(() => {
      const found = /listening on (http:\/\/127\.0\.0\.1:\d+\S*)/.exec(webhookOutput);
      if (found) resolve(found[1]);
      else if (Date.now() - started > 10_000 || webhook.exitCode !== null) reject(new Error(`the webhook example did not start: ${webhookOutput}`));
      else return;
      clearInterval(poll);
    }, 25);
  });
  const delivery = JSON.stringify({ id: "evt_pack_1", event: "client.created", workspaceId: "ws_1", timestamp: "2026-01-01T00:00:00.000Z", changes: null, data: { id: "c_1" } });
  const signature = `sha256=${createHmac("sha256", webhookSecret).update(delivery).digest("hex")}`;
  const post = (headers, body = delivery) => fetch(webhookUrl, { method: "POST", headers: { "content-type": "application/json", ...headers }, body }).then((r) => r.status);
  check((await post({ "x-webhook-signature": signature })) === 200, "webhook example: a signed delivery is accepted");
  check((await post({})) === 401, "webhook example: a delivery without a signature is refused");
  check((await post({ "x-webhook-signature": signature }, delivery.replace("c_1", "c_2"))) === 401, "webhook example: an altered body is refused");
} finally {
  webhook.kill();
}

console.log(`pack-and-use: consumer ready at ${consumer}`);
