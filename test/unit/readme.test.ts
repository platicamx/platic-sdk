import { createHmac } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as sdk from "../../src/index.js";
import { calls, fail, fakeFetch, json, ok, type Reply } from "./fake-fetch.js";

/*
 * The README is part of the API: every TypeScript block compiles against the SDK's types, the main ones run against a
 * fake API exactly as written, the resource table lists every resource and method of the client, and every local link
 * and anchor exists.
 */

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const readme = read("README.md");
const pkg = JSON.parse(read("package.json")) as { version: string };

interface Block {
  file: string;
  heading: string;
  lang: string;
  code: string;
  /** Line of the README where the code starts (1-based). */
  line: number;
}

/** Every fenced block, with the closest heading above it. */
function blocksOf(markdown: string, file = "README.md"): Block[] {
  const out: Block[] = [];
  const lines = markdown.split("\n");
  let heading = "";
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const title = /^#{1,6} (.+)$/.exec(line);
    if (title) heading = title[1]!;
    const open = /^```(\w*)$/.exec(line);
    if (!open) continue;
    const start = i + 1;
    let end = start;
    while (end < lines.length && lines[end] !== "```") end += 1;
    out.push({ file, heading, lang: open[1]!, code: lines.slice(start, end).join("\n"), line: start + 1 });
    i = end;
  }
  return out;
}

const blocks = blocksOf(readme);
const tsBlocks = blocks.filter((block) => block.lang === "ts");
const blockUnder = (heading: string) => {
  const found = tsBlocks.filter((block) => block.heading === heading);
  if (found.length === 0) throw new Error(`README: no ts block under "${heading}"`);
  return found[0]!;
};

/** The block's imports (from `platic-sdk`) and the rest of its code. */
function split(code: string): { imports: string[]; body: string } {
  const lines = code.split("\n");
  return {
    imports: lines.filter((line) => line.startsWith("import ")),
    body: lines.filter((line) => !line.startsWith("import ")).join("\n"),
  };
}

describe("README: every TypeScript block compiles", () => {
  // What the snippets assume exists: a client and an agent made earlier in the README.
  const PRELUDE = 'declare const platic: import("../../src/index.js").Platic;\ndeclare const agent: import("../../src/index.js").AgentResource;\n';
  const checked = [...tsBlocks, ...blocksOf(read("examples/README.md"), "examples/README.md").filter((block) => block.lang === "ts")];

  it(`type-checks the ${checked.length} blocks of README.md and examples/README.md under strict NodeNext, with the SDK's own types`, () => {
    expect(tsBlocks.length).toBeGreaterThanOrEqual(15);
    const dir = new URL("test/unit/", root).pathname;
    const files = new Map<string, { source: string; block: Block; offset: number }>();
    checked.forEach((block, index) => {
      const { imports, body } = split(block.code);
      const head = `${imports.map((line) => line.replace('from "platic-sdk"', 'from "../../src/index.js"')).join("\n")}\n${PRELUDE}export async function readmeBlock(): Promise<void> {\n`;
      files.set(`${dir}readme-block-${index}.ts`, { source: `${head}${body}\n}\n`, block, offset: head.split("\n").length - 1 });
    });

    const options: ts.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      lib: ["lib.es2022.d.ts"],
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      types: ["node"],
      strict: true,
      noUncheckedIndexedAccess: true,
      skipLibCheck: true,
      noEmit: true,
    };
    const host = ts.createCompilerHost(options);
    const getSourceFile = host.getSourceFile.bind(host);
    host.getSourceFile = (name, language, onError) => {
      const virtual = files.get(name);
      return virtual ? ts.createSourceFile(name, virtual.source, language) : getSourceFile(name, language, onError);
    };
    const fileExists = host.fileExists.bind(host);
    host.fileExists = (name) => files.has(name) || fileExists(name);
    const program = ts.createProgram([...files.keys()], options, host);

    const problems = ts
      .getPreEmitDiagnostics(program)
      .filter((d) => d.file && files.has(d.file.fileName))
      .map((d) => {
        const virtual = files.get(d.file!.fileName)!;
        const { line } = d.file!.getLineAndCharacterOfPosition(d.start ?? 0);
        return `${virtual.block.file}:${virtual.block.line + line - virtual.offset} (${virtual.block.heading}): ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`;
      });
    expect(problems).toEqual([]);
  });
});

/** Runs a README block against a fake API: `platic`, `agent` and the SDK's exports are in scope, as in the README. */
async function run(block: Block, replies: Reply[], extra: { names?: string[]; values?: unknown[]; tail?: string } = {}) {
  const { fetch, sent } = fakeFetch(...replies);
  class FakePlatic extends sdk.Platic {
    constructor(options: sdk.ClientOptions) {
      super({ ...options, fetch });
    }
  }
  const scope: Record<string, unknown> = { ...sdk, Platic: FakePlatic, platic: new FakePlatic({ apiKey: "pl_key_k_secret" }), agent: { id: "agent_1" } };
  const names = [...Object.keys(scope), ...(extra.names ?? [])];
  const { body } = split(block.code);
  // A block of its own, so the snippet may declare `platic` or `agent` again, as the Quickstart does.
  const source = `export default async function (${names.join(", ")}) {\n{\n${body}\n${extra.tail ?? ""}\n}\n}`;
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const module = (await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`)) as { default: (...args: unknown[]) => Promise<unknown> };
  const result = await module.default(...Object.values(scope), ...(extra.values ?? []));
  return { sent, result };
}

describe("README: the main blocks run as written", () => {
  afterEach(() => vi.restoreAllMocks());
  const quiet = () => ({ log: vi.spyOn(console, "log").mockImplementation(() => {}), error: vi.spyOn(console, "error").mockImplementation(() => {}) });
  const turn = (conversationId: string, text: string) =>
    ok({
      status: "completed",
      id: "c_1",
      conversationId,
      clientId: "u_1",
      agentId: "agent_1",
      messages: [{ id: "m1", role: "assistant", content: text, contentType: "text" }],
    });

  it("Quickstart: creates an agent, sends a turn, prints the replies and continues the chat", async () => {
    const { log } = quiet();
    vi.stubEnv("PLATIC_API_KEY", "pl_key_quickstart");
    const { sent } = await run(blockUnder("Quickstart"), [ok({ id: "agent_9" }, 201), turn("chat_1", "The Team plan."), turn("chat_1", "$50 a month.")]);
    expect(calls(sent)).toEqual(["POST /v1/agents", "POST /v1/chat", "POST /v1/chat"]);
    expect(sent[0]!.headers.authorization).toBe("Bearer pl_key_quickstart");
    expect(sent[1]!.body).toEqual({ agentId: "agent_9", message: "Which plan fits a team of 25?" });
    expect(sent[2]!.body).toEqual({ conversationId: "chat_1", message: "And the price?" });
    expect(log).toHaveBeenCalledWith("The Team plan.");
  });

  it("Agents and versions: changes the draft, publishes and rolls back", async () => {
    const { sent } = await run(blockUnder("Agents and versions"), [ok({ changed: true }), ok({ agentId: "agent_1" }), ok({ agentId: "agent_1" })]);
    expect(calls(sent)).toEqual(["PATCH /v1/agents/agent_1/draft", "POST /v1/agents/agent_1/publication", "POST /v1/agents/agent_1/publication/rollback"]);
    expect(sent.map((r) => r.body)).toEqual([{ instructions: "Answer in Spanish, briefly." }, undefined, { versionId: "v1" }]);
  });

  it("Models and reasoning effort: a suffixed model, a fallback only with a key connected, and the efforts a model accepts", async () => {
    const { log } = quiet();
    const unsupported = () =>
      fail(422, "UNSUPPORTED_REASONING_EFFORT", "gpt-6.1-sol does not accept the reasoning effort 'none'", {
        issues: [{ path: ["model"], message: "not accepted" }],
        model: "gpt-6.1-sol",
        effort: "none",
        supportedEfforts: ["low", "medium", "high", "xhigh"],
      });
    const block = blockUnder("Models and reasoning effort");
    const withKey = await run(block, [ok({ changed: true }), ok([{ provider: "openai", status: "connected" }]), ok({ changed: true }), unsupported()]);
    expect(calls(withKey.sent)).toEqual(["PATCH /v1/agents/agent_1/draft", "GET /v1/ai-providers", "PATCH /v1/agents/agent_1/draft", "PATCH /v1/agents/agent_1/draft"]);
    expect(withKey.sent.map((r) => r.body)).toEqual([{ model: "gpt-6.1-terra-high" }, undefined, { fallbackModels: ["openai/gpt-6.1-terra-high"] }, { model: "gpt-6.1-sol-none" }]);
    expect(log).toHaveBeenCalledWith("gpt-6.1-sol accepts low, medium, high, xhigh");
    const withoutKey = await run(block, [ok({ changed: true }), ok([{ provider: "openai", status: "not_connected" }]), unsupported()]);
    expect(calls(withoutKey.sent)).toEqual(["PATCH /v1/agents/agent_1/draft", "GET /v1/ai-providers", "PATCH /v1/agents/agent_1/draft"]);
  });

  it("Chat: talks as a contact and reads the chat back", async () => {
    const { sent } = await run(blockUnder("Chat"), [turn("chat_7", "On its way."), ok({ id: "c_1", messages: [] })]);
    expect(calls(sent)).toEqual(["POST /v1/chat", "GET /v1/chat/c_1"]);
    expect(sent[0]!.body).toEqual({ agentId: "agent_1", client: { id: "user-8812", name: "Ana López" }, message: "Where is my order?" });
  });

  it("Channels: starts a connection, says where to authorize it and waits", async () => {
    const { log } = quiet();
    const connection = {
      id: "chc_1",
      completion: "authorize",
      status: "awaiting_user",
      authorizeIn: "https://app.platica.mx/connect/chc_1",
      shareUrl: "https://app.platica.mx/connect/chc_1?t=share",
    };
    const { sent } = await run(blockUnder("Channels"), [ok(connection, 201), ok({ ...connection, status: "connected", authorizeIn: null, shareUrl: null, channels: [] })]);
    expect(calls(sent)).toEqual(["POST /v1/channels/connections", "GET /v1/channels/connections/chc_1"]);
    expect(sent[0]!.body).toEqual({ type: "messenger", agentId: "agent_1" });
    expect(log).toHaveBeenCalledWith(`Send ${connection.shareUrl} to whoever manages the page`);
  });

  it("Web chats: creates one and prints the code to paste", async () => {
    const { log } = quiet();
    const script = '<script src="https://chat.platica.mx/widget.js" data-webchat="wc_pub_1" defer></script>';
    const { sent } = await run(blockUnder("Web chats"), [ok({ id: "wc-1", embed: { publicKey: "wc_pub_1", script, inline: null, pageUrl: null } }, 201)]);
    expect(calls(sent)).toEqual(["POST /v1/webchats"]);
    expect(sent[0]!.body).toEqual({ name: "Support", agentId: "agent_1", allowedDomains: ["example.com"] });
    expect(log).toHaveBeenCalledWith(script);
  });

  it("Contacts and messages: creates the contact and sends the template with its example filled", async () => {
    const template = { name: "order_update", language: "es_MX", api_example: { name: "order_update", params: ["{{1}}"] } };
    const { sent } = await run(blockUnder("Contacts and messages"), [
      ok({ id: "c1", wasUpdated: false }, 201),
      ok({ ...template, workspaceId: "ws1" }),
      json(200, { messageId: "m1", kind: "template", status: "sent", timestamp: "2030-01-02T03:04:05.000Z" }),
    ]);
    expect(calls(sent)).toEqual(["POST /v1/clients", "GET /v1/whatsapp/templates/order_update", "POST /v1/messages/template"]);
    expect(sent[2]!.body).toEqual({ channelId: "wb-123", conversationId: "5215512345678", template: { name: "order_update", params: ["1001"] } });
  });

  it("Conversations: lists, reads one with its history, searches and counts", async () => {
    const { log } = quiet();
    const meta = { fields: ["id"], include: [], requestId: "r1" };
    const pagination = { limit: 50, returnedCount: 1, hasMore: false };
    const search = {
      mode: "hybrid",
      totalRelation: "candidate_window",
      candidateWindow: 250,
      engines: { lexical: { status: "ok", candidates: 1, found: 1 }, semantic: { status: "ok", candidates: 1 } },
    };
    const { sent } = await run(blockUnder("Conversations"), [
      json(200, { status: "success", data: [{ id: "conv_1", contactName: "Ana" }], nextPageToken: null, pagination, meta, included: { agents: [] } }),
      json(200, { status: "success", data: { id: "conv_123", status: "active" }, meta }),
      json(200, { status: "success", data: [{ id: "m1", sender: { type: "contact", id: "c1" }, content: "Hi" }], nextPageToken: null, pagination, meta }),
      json(200, { status: "success", data: [{ id: "conv_9", score: 0.03, snippet: "a refund" }], nextPageToken: null, pagination, meta: { ...meta, search } }),
      json(200, { status: "success", data: { total: 7, totalRelation: "exact", byOperation: { supervised: 2 }, byStatus: { active: 5 } }, meta: { requestId: "r2" } }),
    ]);
    expect(calls(sent)).toEqual([
      "GET /v2/conversations",
      "GET /v2/conversations/conv_123",
      "GET /v2/conversations/conv_123/messages",
      "POST /v2/conversations/search",
      "GET /v2/conversations/counts",
    ]);
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ status: "active", operation: "supervised", fields: "contactName,agentId,lastActivityAt", include: "agents" });
    expect(Object.fromEntries(sent[2]!.url.searchParams)).toEqual({ sortDirection: "asc" });
    expect(sent[3]!.body).toMatchObject({ query: "refund", filters: { statuses: ["active", "finished"] } });
    expect(Object.fromEntries(sent[4]!.url.searchParams)).toEqual({ groupBy: "operation,status" });
    expect(log).toHaveBeenCalledWith("conv_9", 0.03, "a refund");
    expect(log).toHaveBeenCalledWith(7, 2, 5);
  });

  it("Conversation actions: pauses, resumes, waits, tags, assigns with a version, finishes and archives in bulk", async () => {
    const { log } = quiet();
    const meta = (action: string, extra: Record<string, unknown> = {}) => ({
      fields: ["id"],
      include: [],
      requestId: "r1",
      resourceVersion: "v_2",
      action,
      changed: true,
      effects: {},
      replayed: false,
      ...extra,
    });
    const acted = (action: string, data: unknown = { id: "conv_123" }, extra: Record<string, unknown> = {}) => json(200, { status: "success", data, meta: meta(action, extra) });
    const { sent } = await run(blockUnder("Conversation actions"), [
      acted("pause"),
      acted("resume"),
      acted("wait"),
      acted("tags", undefined, { effects: { added: ["vip"], removed: [] } }),
      json(200, {
        status: "success",
        data: { id: "conv_123", assigneeIds: ["luis@example.com"] },
        meta: { fields: ["id", "assigneeIds"], include: [], requestId: "r1", resourceVersion: "v_1" },
      }),
      fail(412, "VERSION_MISMATCH", "The conversation changed", { currentVersion: "v_3" }),
      acted("finish", { id: "conv_123", status: "finished" }, { effects: { reusable: true } }),
      json(200, {
        status: "success",
        data: {
          results: [
            { id: "conv_1", ok: true, changed: true, effects: {} },
            { id: "conv_2", ok: false, error: { code: "CASE_OPEN", message: "Open case" } },
          ],
        },
        meta: { requestId: "r2", action: "archive", replayed: false },
      }),
    ]);
    expect(calls(sent)).toEqual([
      "POST /v2/conversations/conv_123/pause",
      "POST /v2/conversations/conv_123/resume",
      "POST /v2/conversations/conv_123/wait",
      "PATCH /v2/conversations/conv_123/tags",
      "GET /v2/conversations/conv_123",
      "PUT /v2/conversations/conv_123/assignees",
      "POST /v2/conversations/conv_123/finish",
      "POST /v2/conversations/bulk",
    ]);
    expect(sent[1]!.body).toEqual({ instruction: "Offer the Monday 10:00 appointment." });
    expect(sent[5]!.body).toEqual({ assigneeIds: ["luis@example.com", "ana@example.com"] });
    expect(sent[5]!.headers["if-resource-version"]).toBe("v_1");
    expect(sent.filter((r) => r.method !== "GET").every((r) => /^platic-sdk-/.test(r.headers["idempotency-key"] ?? ""))).toBe(true);
    expect(log).toHaveBeenCalledWith("The conversation changed since it was read; read it again and retry");
    expect(log).toHaveBeenCalledWith("finished", true, { reusable: true });
    expect(log).toHaveBeenCalledWith("conv_2", "CASE_OPEN");
  });

  it("Email: starts a thread, replies in it and lists the email conversations", async () => {
    const started = { conversationId: "conv_1", messageId: "m1", clientId: "c1", threadStarted: true, scheduled: false };
    const { sent } = await run(blockUnder("Email"), [
      ok(started, 201),
      ok({ ...started, messageId: "m2", threadStarted: false }),
      json(200, { status: "success", data: [], nextPageToken: null, pagination: { limit: 25, returnedCount: 0, hasMore: false }, meta: { fields: ["id"], include: [] } }),
    ]);
    expect(calls(sent)).toEqual(["POST /v1/messages/email", "POST /v1/messages/email", "GET /v2/conversations"]);
    expect(sent[1]!.body).toEqual({ channelId: "em-sales@example.com", conversationId: "conv_1", text: "Did you get a chance to look?" });
    expect(Object.fromEntries(sent[2]!.url.searchParams)).toEqual({ platform: "email", fields: "email,lastActivityAt" });
  });

  it("Webhooks: the receiver accepts a signed delivery and refuses an unsigned or altered one", async () => {
    const secret = "whsec_readme_test_1";
    vi.stubEnv("PLATIC_WEBHOOK_SECRET", secret);
    const { log } = quiet();
    const body = JSON.stringify({
      id: "evt_1",
      event: "message.created",
      workspaceId: "ws1",
      timestamp: "2030-01-01T00:00:00.000Z",
      changes: null,
      data: { message: { content: "Hola", role: "user", images: ["https://cdn.example.com/a.jpg"] } },
    });
    const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
    const receiver = tsBlocks.find((block) => block.heading === "Webhooks" && block.code.includes("parseWebhookEvent"))!;
    const deliver = async (headers: Record<string, string>, payload = body) => {
      const request = new Request("https://example.com/webhooks/platic", { method: "POST", headers, body: payload });
      const { result } = await run(receiver, [], { names: ["request"], values: [request], tail: "return handleWebhook(request);" });
      return (result as Response).status;
    };
    expect(await deliver({ "x-webhook-signature": signature })).toBe(200);
    expect(log).toHaveBeenCalledWith("Hola", [{ type: "image", url: "https://cdn.example.com/a.jpg", mimeType: null, name: null, caption: null }]);
    const internal = body.replace('"role":"user"', '"role":"tool"');
    log.mockClear();
    expect(await deliver({ "x-webhook-signature": `sha256=${createHmac("sha256", secret).update(internal).digest("hex")}` }, internal)).toBe(200);
    expect(log).not.toHaveBeenCalled();
    expect(await deliver({})).toBe(401);
    expect(await deliver({ "x-webhook-signature": signature }, body.replace("Hola", "Adiós"))).toBe(401);
  });

  it("Pagination: reads a page, the next one, and iterates", async () => {
    const { log } = quiet();
    const page = (clients: unknown[], nextPageToken: string | null) => json(200, { workspaces: [{ id: "ws1", name: "Main", clients }], nextPageToken });
    const contact = { id: "c1", name: "Ana" };
    const { sent } = await run(blockUnder("Pagination"), [page([contact], "t2"), page([], null), page([contact], null)]);
    expect(calls(sent)).toEqual(["GET /v1/clients", "GET /v1/clients", "GET /v1/clients"]);
    expect(sent.map((r) => r.url.searchParams.get("pageToken"))).toEqual([null, "t2", null]);
    expect(log).toHaveBeenCalledWith("c1", "Ana");
  });

  it("Errors: tells a rollback to a version never published from any other API error", async () => {
    const { log, error } = quiet();
    await run(blockUnder("Errors"), [fail(409, "NOT_PREVIOUSLY_PUBLISHED", "v3 was never published")]);
    expect(log).toHaveBeenCalledWith("v3 was never published; nothing changed");
    await run(blockUnder("Errors"), [fail(404, "AGENT_NOT_FOUND", "No agent agent_1")]);
    expect(error).toHaveBeenCalledWith("rollback: 404 AGENT_NOT_FOUND No agent agent_1");
  });
});

describe("README: the resource table lists every resource and method of the client", () => {
  // Private methods TypeScript hides but the prototype still carries. The @ts-expect-error fails if one becomes public.
  // @ts-expect-error `upload` is private
  void sdk.Files.prototype.upload;
  const PRIVATE = new Set(["files.upload"]);

  /** `{ "agents.draft": ["get", …] }` from the client itself. */
  function actual(): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    const walk = (value: object, path: string) => {
      const methods = Object.getOwnPropertyNames(Object.getPrototypeOf(value)).filter(
        (name) => name !== "constructor" && !PRIVATE.has(`${path}.${name}`) && typeof (value as Record<string, unknown>)[name] === "function",
      );
      if (methods.length) out[path] = methods.sort();
      for (const [key, child] of Object.entries(value)) if (key !== "transport" && child && typeof child === "object") walk(child, path ? `${path}.${key}` : key);
    };
    walk(new sdk.Platic({ apiKey: "pl_key_k_secret", fetch: fakeFetch(ok({})).fetch }), "");
    return out;
  }

  /** The same map, read from the table under "Resources". */
  function documented(): Record<string, string[]> {
    const section = readme.slice(readme.indexOf("## Resources"), readme.indexOf("### Agents and versions"));
    const rows = section.split("\n").filter((line) => line.startsWith("| `"));
    const out: Record<string, string[]> = {};
    const names = (text: string) => [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]!);
    for (const row of rows) {
      const [propertyCell, , methodsCell] = row.split(" | ").map((cell) => cell.replace(/^\| /, ""));
      const properties = names(propertyCell!);
      const plain: string[][] = [];
      for (const segment of methodsCell!.replace(/ \|$/, "").split(" · ")) {
        const sub = /^`([^`]+)`: (.*)$/.exec(segment);
        if (sub) out[`${properties[properties.length - 1]}.${sub[1]}`] = names(sub[2]!).sort();
        else plain.push(names(segment).sort());
      }
      properties.forEach((property, i) => {
        const methods = plain.length === properties.length ? plain[i] : plain[0];
        if (methods?.length) out[property] = methods;
      });
    }
    return out;
  }

  it("matches the client exactly", () => {
    expect(documented()).toEqual(actual());
  });
});

describe("README and the repository agree", () => {
  it("installs the package from npm", () => {
    expect(readme).toContain("npm install platic-sdk\n");
    expect(read("examples/README.md")).toContain("npm install platic-sdk\n");
  });

  it("the CHANGELOG's first version is this one (a pre-release goes under it), and the license is MIT", () => {
    const first = /^## \[(\d[^\]]*)\]/m.exec(read("CHANGELOG.md"))?.[1];
    expect(first).toBe(pkg.version.replace(/-.*$/, ""));
    expect(read("LICENSE")).toMatch(/^MIT License\n/);
    expect((JSON.parse(read("package.json")) as { license: string }).license).toBe("MIT");
  });

  it("every local link and anchor exists", () => {
    const slug = (heading: string) =>
      heading
        .toLowerCase()
        .replace(/[^\p{L}\p{N} _-]/gu, "")
        .replace(/ /g, "-");
    const anchorsOf = (markdown: string) => new Set([...markdown.replace(/^```[\s\S]*?^```$/gm, "").matchAll(/^#{1,6} (.+)$/gm)].map((m) => slug(m[1]!)));
    for (const file of ["README.md", "CHANGELOG.md", "CONTRIBUTING.md", "SECURITY.md", "examples/README.md"]) {
      const text = read(file);
      const base = new URL(file, root);
      for (const [, target] of text.matchAll(/\]\((\.{0,2}\/?[^)\s:]*?)\)/g)) {
        if (!target || target.startsWith("http")) continue;
        const [path, anchor] = target.split("#");
        const resolved = path ? new URL(path, base) : base;
        expect(existsSync(resolved), `${file}: link ${target}`).toBe(true);
        if (anchor && resolved.pathname.endsWith(".md")) expect(anchorsOf(readFileSync(resolved, "utf8")).has(anchor), `${file}: anchor ${target}`).toBe(true);
      }
    }
  });

  it("examples/README.md lists every example", () => {
    const list = read("examples/README.md");
    for (const name of readdirSync(new URL("examples/", root)).filter((file) => file.endsWith(".mjs"))) expect(list).toContain(`(./${name})`);
  });

  it("says nothing of ETags, If-Match, idempotency keys or revisions", () => {
    // The SDK sends its own retry key; `expectedVersion` (a conversation action's guard) is the only version a caller passes.
    expect(readme).not.toMatch(/\betag|if-match|ifMatch|idempotency[ -]?key|revision/i);
  });
});
