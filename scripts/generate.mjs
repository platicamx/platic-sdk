#!/usr/bin/env node
// Generates the contract files of the SDK from the API's three public OpenAPI documents (see openapi/SOURCE.md):
//   openapi/agents-v1.json (agents and evals)
//     src/generated/types.ts       one TypeScript type per component schema, plus the inline `data` of each answer
//   openapi/files-v1.json (the workspace's files and the files of an agent)
//     src/generated/files.ts       its types (prefixed `File`) and error codes
//   openapi/support-v1.json (escalations, cases and the escalations of an agent)
//     src/generated/support.ts     its types and error codes
//   openapi/conversations-v2.json (conversations V2: /v2/conversations, its search, counts and actions)
//     src/generated/conversations.ts  its types, and the whole answer of each operation (`data`, `included`, `meta`)
//   all four
//     src/generated/operations.ts  one entry per operation: method, path, parameters, body and answer
// `--check` writes nothing and fails if the files on disk are not exactly what the OpenAPI gives.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const root = new URL("..", import.meta.url);
const check = process.argv.includes("--check");

const load = (file) => {
  const text = readFileSync(new URL(file, root), "utf8");
  return { file, spec: JSON.parse(text), sha: createHash("sha256").update(text).digest("hex") };
};
const agents = load("openapi/agents-v1.json");
const files = load("openapi/files-v1.json");
const support = load("openapi/support-v1.json");
const conversations = load("openapi/conversations-v2.json");

/**
 * A field the API keeps but no longer recommends, which its document says in words: a description that starts with
 * `Deprecated:` (none in the agents document today). The generated type says it with `@deprecated`, which editors
 * show.
 */
const DEPRECATED_TEXT = /^Deprecated:\s*/;
for (const source of [agents, files, support, conversations]) {
  walk(source.spec, (node) => {
    if (typeof node.description !== "string" || !DEPRECATED_TEXT.test(node.description)) return;
    const why = node.description.replace(DEPRECATED_TEXT, "");
    node.description = `@deprecated ${why.charAt(0).toUpperCase()}${why.slice(1)}`;
  });
}

/**
 * Fields the API keeps but no longer recommends, which its documents do not mark yet: the generated type says so with
 * `@deprecated`. `[document, schema, path of the property inside it, why]`. None today.
 */
const DEPRECATED = [];
for (const [source, schemaName, path, why] of DEPRECATED) {
  let node = source.spec.components.schemas[schemaName];
  for (const name of path) node = node?.properties?.[name];
  if (!node) throw new Error(`${source.file}: ${schemaName}.${path.join(".")} is gone; remove it from DEPRECATED`);
  node.description = `@deprecated ${why}${node.description ? ` ${node.description}` : ""}`;
}

const refName = (ref) => ref.split("/").pop();
// The name a $ref is written with: the schema's own name, or the prefixed one while the files' types are generated.
let typeName = (name) => name;
const ident = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const key = (name) => (ident.test(name) ? name : JSON.stringify(name));
const pad = (depth) => "  ".repeat(depth);
const comment = (text, depth) => (text ? `${pad(depth)}/** ${text.replace(/\*\//g, "*\\/").replace(/\n+/g, " ")} */\n` : "");
const pascal = (name) => name[0].toUpperCase() + name.slice(1);
const union = (parts) => {
  const unique = [...new Set(parts)];
  return unique.length === 1 ? unique[0] : unique.join(" | ");
};

/** A JSON Schema (the subset zod-to-json-schema writes) as a TypeScript type. */
function tsType(schema, depth) {
  if (!schema || Object.keys(schema).length === 0 || (Object.keys(schema).length === 1 && schema.description)) return "unknown";
  if (schema.$ref) return typeName(refName(schema.$ref));
  if (schema.anyOf || schema.oneOf) return union((schema.anyOf ?? schema.oneOf).map((part) => wrap(tsType(part, depth))));
  if (schema.allOf) return schema.allOf.map((part) => wrap(tsType(part, depth))).join(" & ");
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  if (schema.enum) return union(schema.enum.map((value) => JSON.stringify(value)));
  if (Array.isArray(schema.type)) return union(schema.type.map((type) => tsType({ ...schema, type }, depth)));
  switch (schema.type) {
    case "string":
      return "string";
    case "number":
    case "integer":
      return "number";
    case "boolean":
      return "boolean";
    case "null":
      return "null";
    case "array":
      return `Array<${schema.items ? tsType(schema.items, depth) : "unknown"}>`;
    case "object":
    case undefined:
      return objectType(schema, depth);
    default:
      throw new Error(`Unsupported schema type ${schema.type}`);
  }
}
const wrap = (type) => (type.includes(" | ") || type.includes(" & ") ? `(${type})` : type);

function objectType(schema, depth) {
  const properties = schema.properties ?? {};
  const required = new Set(schema.required ?? []);
  const lines = Object.entries(properties).map(
    ([name, property]) => `${comment(property.description, depth + 1)}${pad(depth + 1)}${key(name)}${required.has(name) ? "" : "?"}: ${tsType(property, depth + 1)};`,
  );
  const extra = schema.additionalProperties;
  if (extra && extra !== false) lines.push(`${pad(depth + 1)}[key: string]: ${extra === true ? "unknown" : tsType(extra, depth + 1)};`);
  if (lines.length === 0) return extra === false ? "Record<string, never>" : "Record<string, unknown>";
  return `{\n${lines.join("\n")}\n${pad(depth)}}`;
}

/** An interface for a plain object schema; a type alias for anything else, unions of objects included. */
const declaration = (name, schema, body) =>
  body.startsWith("{\n") && !schema.anyOf && !schema.oneOf && !schema.allOf ? `export interface ${name} ${body}\n` : `export type ${name} = ${body};\n`;

const header = (source, what) =>
  `// Generated by scripts/generate.mjs from ${source.file} (sha256 ${source.sha}). Do not edit: ${what}\n` +
  `// change the OpenAPI and run \`npm run generate\`.\n/* eslint-disable */\n`;

/** The stable codes of a document: `details.code` of its error body (whose `details` may also be a text). */
const errorCodes = (spec) => {
  const details = spec.components.schemas.ErrorResponse.properties.details;
  return (details.anyOf?.find((part) => part.type === "object") ?? details).properties.code.enum;
};

/**
 * The request headers a public document may declare, and only on a change: `Idempotency-Key` (the SDK sends its own
 * on every change, the same on every retry) and `If-Resource-Version` (sent from the `expectedVersion` option). Any
 * other header parameter means the vendored file is not the public one, and the generation stops.
 */
const PUBLIC_HEADERS = ["Idempotency-Key", "If-Resource-Version"];

/** The operations of a document. */
function operationsOf({ file, spec }) {
  const parameter = (item) => (item.$ref ? spec.components.parameters[refName(item.$ref)] : item);
  const ops = [];
  const inline = [];
  for (const [path, item] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(item)) {
      if (method === "parameters") continue;
      const id = op.operationId;
      const params = [...(item.parameters ?? []), ...(op.parameters ?? [])].map(parameter);
      const headers = params.filter((p) => p.in === "header").map((p) => p.name);
      for (const name of headers) {
        if (!PUBLIC_HEADERS.includes(name)) throw new Error(`${file}: ${id} takes the header ${name}; the public contract has no other header parameters`);
        if (method === "get") throw new Error(`${file}: ${id} is a read and takes the header ${name}`);
      }
      const pathParams = [...path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
      for (const name of pathParams) {
        if (!params.some((p) => p.in === "path" && p.name === name)) throw new Error(`${id}: path parameter ${name} is not declared`);
      }
      // Only 2xx are answers; a documented 4xx (the `409 CONFLICT` of a save) is an error body.
      const successes = Object.entries(op.responses).filter(([code]) => /^2\d\d$/.test(code));
      if (successes.length === 0) throw new Error(`${id}: no success answer`);
      const answers = successes.map(([code, response]) => {
        if (response.headers && Object.keys(response.headers).length) throw new Error(`${file}: ${id} answers the header ${Object.keys(response.headers)[0]}`);
        return { status: Number(code), schema: response.content?.["application/json"]?.schema ?? null };
      });
      let body = null;
      const bodySchema = op.requestBody?.content?.["application/json"]?.schema;
      if (bodySchema) {
        if (bodySchema.$ref) body = typeName(refName(bodySchema.$ref));
        else {
          body = `${pascal(id)}Body`;
          inline.push({ name: body, schema: bodySchema });
        }
      }
      ops.push({
        operationId: id,
        method: method.toUpperCase(),
        path,
        pathParams,
        // `workspace` is not the operation's: the client sends it from its `workspace` option, on every call.
        query: params.filter((p) => p.in === "query" && p.name !== "workspace").map((p) => ({ name: p.name, required: Boolean(p.required) })),
        body,
        bodyRequired: Boolean(op.requestBody?.required),
        // Left out of the table when the operation takes none.
        headers: headers.length ? PUBLIC_HEADERS.filter((name) => headers.includes(name)) : undefined,
        statuses: answers.map((answer) => answer.status),
        answers,
        summary: op.summary ?? "",
      });
    }
  }
  return { ops, inline };
}

/** `webhookOnly`: schemas of what is sent to webhooks, which keep `revision`; no answer uses them. */
const forbidden = (source, webhookOnly = []) => {
  for (const name of Object.keys(source.spec.components.schemas)) {
    if (webhookOnly.includes(name)) continue;
    walk(source.spec.components.schemas[name], (node) => {
      for (const banned of ["etag", "revision", "currentEtag"]) {
        if (node.properties && banned in node.properties) throw new Error(`${source.file}: ${name} still has \`${banned}\`; it is not the public contract`);
      }
    });
  }
};
function walk(value, visit) {
  if (Array.isArray(value)) return value.forEach((item) => walk(item, visit));
  if (!value || typeof value !== "object") return;
  visit(value);
  for (const item of Object.values(value)) walk(item, visit);
}
forbidden(agents);
forbidden(files);
const SUPPORT_WEBHOOK_SCHEMAS = ["CaseWebhookPayload", "CaseRecord", "CaseEventRecord"];
forbidden(support, SUPPORT_WEBHOOK_SCHEMAS);
forbidden(conversations);

// --- types.ts: agents and evals ---
// Every answer is `{ status: "success", data }`; a page adds `nextPageToken` next to `data`. `data` is a named schema
// or, for lists, written inline: those get the name `<OperationId>Data`.
const agentOps = operationsOf(agents);
let types = header(agents, "types of the agents and evals contract;");
for (const [name, schema] of Object.entries(agents.spec.components.schemas)) {
  types += `\n${comment(schema.description, 0)}${declaration(name, schema, tsType(schema, 0))}`;
}
for (const { name, schema } of agentOps.inline) types += `\n${declaration(name, schema, tsType(schema, 0))}`;
for (const op of agentOps.ops) {
  if (op.answers.length !== 1) throw new Error(`${op.operationId}: one success answer expected`);
  const envelope = op.answers[0].schema;
  const data = envelope?.properties?.data;
  if (!data || envelope.properties.status?.const !== "success") throw new Error(`${op.operationId}: the answer must be { status: "success", data }`);
  op.paged = "nextPageToken" in envelope.properties;
  if (data.$ref) op.data = refName(data.$ref);
  else {
    op.data = `${pascal(op.operationId)}Data`;
    types += `\n/** \`data\` of ${op.operationId}. */\n${declaration(op.data, data, tsType(data, 0))}`;
  }
}
types += `\n/** Every stable error code of agents and evals (\`details.code\`). */\nexport type ErrorCode = ${union(errorCodes(agents.spec).map((code) => JSON.stringify(code)))};\n`;

// --- files.ts ---
// The files' answers are named envelopes (`{ status, data }`, pages with `nextPageToken`, `{ status, data, upload }`);
// some operations answer more than one status, and 204 has no body. src/core/files-contract.ts names their parts.
typeName = (name) => (name.startsWith("File") ? name : `File${name}`);
const fileOps = operationsOf(files);
let filesOut = header(files, "types of the files contract;");
for (const [name, schema] of Object.entries(files.spec.components.schemas)) {
  filesOut += `\n${comment(schema.description, 0)}${declaration(typeName(name), schema, tsType(schema, 0))}`;
}
for (const { name, schema } of fileOps.inline) filesOut += `\n${declaration(typeName(name), schema, tsType(schema, 0))}`;
for (const op of fileOps.ops) {
  op.responses = [
    ...new Set(
      op.answers.flatMap(({ schema }) => {
        if (!schema) return ["null"];
        const parts = schema.$ref ? [schema] : (schema.anyOf ?? []);
        if (parts.length === 0 || parts.some((part) => !part.$ref)) throw new Error(`${op.operationId}: each answer must be a named schema`);
        return parts.map((part) => typeName(refName(part.$ref)));
      }),
    ),
  ];
  op.paged = op.answers.some(({ schema }) => schema?.$ref && "nextPageToken" in (files.spec.components.schemas[refName(schema.$ref)].properties ?? {}));
}
filesOut += `\n/** Every stable error code of the files (\`details.code\`). */\nexport type FileErrorCode = ${union(errorCodes(files.spec).map((code) => JSON.stringify(code)))};\n`;
typeName = (name) => name;

// --- support.ts ---
// Every answer is `{ status: "success", data }` (a page adds `nextPageToken`); creating answers 201 or 200 (a repeat)
// and disconnecting may answer 204. `data` is a named schema or, for lists, written inline as `<OperationId>Data`. A
// schema whose name the agents contract already has is prefixed `Support` (`ErrorResponse`). The webhook schemas
// keep `revision`, and no answer refers to them.
const agentNames = new Set(Object.keys(agents.spec.components.schemas));
typeName = (name) => (agentNames.has(name) ? `Support${name}` : name);
const supportOps = operationsOf(support);
let supportOut = header(support, "types of the escalations and cases contract;");
for (const [name, schema] of Object.entries(support.spec.components.schemas)) {
  supportOut += `\n${comment(schema.description, 0)}${declaration(typeName(name), schema, tsType(schema, 0))}`;
}
for (const { name, schema } of supportOps.inline) supportOut += `\n${declaration(name, schema, tsType(schema, 0))}`;
for (const op of supportOps.ops) {
  const datas = op.answers.map(({ schema }) => {
    if (!schema) return "null";
    const data = schema.properties?.data;
    if (!data || schema.properties.status?.const !== "success") throw new Error(`${op.operationId}: the answer must be { status: "success", data }`);
    if (data.$ref) {
      if (SUPPORT_WEBHOOK_SCHEMAS.includes(refName(data.$ref))) throw new Error(`${op.operationId}: answers a webhook schema`);
      return typeName(refName(data.$ref));
    }
    return `${pascal(op.operationId)}Data`;
  });
  op.paged = op.answers.some(({ schema }) => schema && "nextPageToken" in schema.properties);
  const inlineData = op.answers.find(({ schema }) => schema && !schema.properties.data.$ref);
  if (inlineData) {
    supportOut += `\n/** \`data\` of ${op.operationId}. */\n${declaration(`${pascal(op.operationId)}Data`, inlineData.schema.properties.data, tsType(inlineData.schema.properties.data, 0))}`;
  }
  op.data = union(datas);
}
supportOut += `\n/** Every stable error code of escalations and cases (\`details.code\`). */\nexport type SupportErrorCode = ${union(errorCodes(support.spec).map((code) => JSON.stringify(code)))};\n`;
typeName = (name) => name;

// --- conversations.ts: conversations V2 ---
// Every answer is `{ status: "success", data, included?, meta }`; a page adds `nextPageToken` and `pagination`. The
// resources keep the whole answer (`Transport.call().body`), so each operation gets its answer type `<OperationId>Answer`
// besides `data`. Schema names are made unambiguous next to the rest of the SDK: `Message` is `ConversationMessage`,
// `Error`, `Meta` and `Pagination` take the `Conversations` prefix, and the search and count schemas take the
// `ConversationSearch` and `ConversationCounts` prefixes (`SearchResult` is `ConversationSearchHit`). Two schemas are the
// ones the SDK already has, and are imported instead of declared again: the email block (`ConversationEmail`,
// src/core/email-contract.ts) and the cases' summary (`ConversationCaseSummary`, the support contract).
const CONVERSATION_RENAMES = {
  Message: "ConversationMessage",
  Error: "ConversationsErrorResponse",
  Meta: "ConversationsMeta",
  Pagination: "ConversationsPagination",
  SearchRequest: "ConversationSearchRequest",
  SearchFilters: "ConversationSearchFilters",
  SearchResult: "ConversationSearchHit",
  SearchScores: "ConversationSearchScores",
  SearchMeta: "ConversationSearchMeta",
  CountsMeta: "ConversationCountsMeta",
};
const CONVERSATION_REUSED = { ConversationEmail: ["ConversationEmail", "../core/email-contract.js"], CaseSummary: ["ConversationCaseSummary", "./support.js"] };
typeName = (name) => CONVERSATION_REUSED[name]?.[0] ?? CONVERSATION_RENAMES[name] ?? name;
const conversationOps = operationsOf(conversations);
let conversationsOut = header(conversations, "types of the conversations V2 contract;");
for (const [type, from] of Object.values(CONVERSATION_REUSED)) conversationsOut += `import type { ${type} } from "${from}";\n`;
for (const [name, schema] of Object.entries(conversations.spec.components.schemas)) {
  if (CONVERSATION_REUSED[name]) continue;
  conversationsOut += `\n${comment(schema.description, 0)}${declaration(typeName(name), schema, tsType(schema, 0))}`;
}
for (const op of conversationOps.ops) {
  if (op.answers.length !== 1) throw new Error(`${op.operationId}: one success answer expected`);
  // An answer is written inline or names a schema (`ConversationActionResponse`, shared by every action).
  const envelope = op.answers[0].schema;
  const resolved = envelope?.$ref ? conversations.spec.components.schemas[refName(envelope.$ref)] : envelope;
  const data = resolved?.properties?.data;
  if (!data || JSON.stringify(resolved.properties.status?.enum) !== JSON.stringify(["success"]))
    throw new Error(`${op.operationId}: the answer must be { status: "success", data }`);
  op.paged = "nextPageToken" in resolved.properties;
  op.answer = `${pascal(op.operationId)}Answer`;
  op.data = tsType(data, 0);
  conversationsOut += `\n/** The whole answer of ${op.operationId}. */\n${declaration(op.answer, envelope, tsType(envelope, 0))}`;
}
typeName = (name) => name;

// --- operations.ts ---
const table = (ops) =>
  ops
    .map(({ operationId, summary, method, path, pathParams, query, body, bodyRequired, headers, statuses, paged }) => {
      return `${comment(summary, 1)}  ${operationId}: ${JSON.stringify({ method, path, pathParams, query, body, bodyRequired, headers, statuses, paged })},\n`;
    })
    .join("");
const agentTypeNames = [...new Set(agentOps.ops.flatMap((op) => [op.data, op.body].filter(Boolean)))].sort();
const fileTypeNames = [...new Set(fileOps.ops.flatMap((op) => [...op.responses, op.body].filter((name) => name && name !== "null")))].sort();
const supportTypeNames = [...new Set(supportOps.ops.flatMap((op) => [...op.data.split(" | "), op.body].filter((name) => name && name !== "null")))].sort();
// The answer, the body and every schema named in `data` (`Array<ConversationSearchHit>` names `ConversationSearchHit`).
const conversationTypeNames = [
  ...new Set(conversationOps.ops.flatMap((op) => [op.answer, op.body, ...(op.data.match(/\b[A-Z]\w*/g) ?? [])].filter((name) => name && name !== "Array"))),
].sort();
let operations =
  `// Generated by scripts/generate.mjs from ${agents.file} (sha256 ${agents.sha}), ${files.file}\n` +
  `// (sha256 ${files.sha}), ${support.file} (sha256 ${support.sha}) and ${conversations.file}\n` +
  `// (sha256 ${conversations.sha}). Do not edit: the\n` +
  `// operations of the contract; change the OpenAPI and run \`npm run generate\`.\n/* eslint-disable */\n`;
operations += `import type { ${agentTypeNames.join(", ")} } from "./types.js";\n`;
operations += `import type { ${fileTypeNames.join(", ")} } from "./files.js";\n`;
operations += `import type { ${supportTypeNames.join(", ")} } from "./support.js";\n`;
operations += `import type { ${conversationTypeNames.join(", ")} } from "./conversations.js";\n\n`;
operations += `/** sha256 and \`info.version\` of the OpenAPI documents this SDK was generated from. */\n`;
operations += `export const AGENTS_OPENAPI_SHA256 = ${JSON.stringify(agents.sha)};\n`;
operations += `export const AGENTS_API_CONTRACT_VERSION = ${JSON.stringify(agents.spec.info.version)};\n`;
operations += `export const FILES_OPENAPI_SHA256 = ${JSON.stringify(files.sha)};\n`;
operations += `export const FILES_API_CONTRACT_VERSION = ${JSON.stringify(files.spec.info.version)};\n`;
operations += `export const SUPPORT_OPENAPI_SHA256 = ${JSON.stringify(support.sha)};\n`;
operations += `export const SUPPORT_API_CONTRACT_VERSION = ${JSON.stringify(support.spec.info.version)};\n`;
operations += `export const CONVERSATIONS_OPENAPI_SHA256 = ${JSON.stringify(conversations.sha)};\n`;
operations += `export const CONVERSATIONS_API_CONTRACT_VERSION = ${JSON.stringify(conversations.spec.info.version)};\n\n`;
operations += `export interface OperationSpec {
  readonly method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  readonly path: string;
  readonly pathParams: readonly string[];
  readonly query: readonly { readonly name: string; readonly required: boolean }[];
  /** Name of the request body's type, or null when the operation takes none. */
  readonly body: string | null;
  readonly bodyRequired: boolean;
  /**
   * The public request headers the operation takes, when it takes any: \`Idempotency-Key\` (the SDK sends its own on
   * every change) and \`If-Resource-Version\` (sent from the \`expectedVersion\` option).
   */
  readonly headers?: readonly ("Idempotency-Key" | "If-Resource-Version")[];
  /** Every success status; 204 answers without a body. */
  readonly statuses: readonly number[];
  /** The answer is a page: \`nextPageToken\` next to \`data\`. */
  readonly paged: boolean;
}

/** Agents and evals. */
export const agentOperations = {
${table(agentOps.ops)}} as const satisfies Record<string, OperationSpec>;

/** The workspace's files and the files of an agent. */
export const fileOperations = {
${table(fileOps.ops)}} as const satisfies Record<string, OperationSpec>;

/** Escalations, cases and the escalations of an agent. */
export const supportOperations = {
${table(supportOps.ops)}} as const satisfies Record<string, OperationSpec>;

/** Conversations V2: reads, search, counts and actions. */
export const conversationOperations = {
${table(conversationOps.ops)}} as const satisfies Record<string, OperationSpec>;

export type AgentOperationId = keyof typeof agentOperations;
export type FileOperationId = keyof typeof fileOperations;
export type SupportOperationId = keyof typeof supportOperations;
export type ConversationOperationId = keyof typeof conversationOperations;

/** Request body and \`data\` of the answer of each agents and evals operation. */
export interface AgentOperationTypes {
`;
for (const op of agentOps.ops) operations += `  ${op.operationId}: { body: ${op.body ?? "undefined"}; data: ${op.data} };\n`;
operations += `}\n\n/** Request body and whole answer (\`null\` for 204) of each files operation. */\nexport interface FileOperationTypes {\n`;
for (const op of fileOps.ops) operations += `  ${op.operationId}: { body: ${op.body ?? "undefined"}; response: ${op.responses.join(" | ")} };\n`;
operations += `}\n\n/** Request body and \`data\` of the answer (\`null\` for 204) of each escalations and cases operation. */\nexport interface SupportOperationTypes {\n`;
for (const op of supportOps.ops) operations += `  ${op.operationId}: { body: ${op.body ?? "undefined"}; data: ${op.data} };\n`;
operations += `}\n\n/** Request body, \`data\` and whole answer of each conversations V2 operation. */\nexport interface ConversationOperationTypes {\n`;
for (const op of conversationOps.ops) operations += `  ${op.operationId}: { body: ${op.body ?? "undefined"}; data: ${op.data}; answer: ${op.answer} };\n`;
operations += `}\n`;

const outputs = {
  "src/generated/types.ts": types,
  "src/generated/files.ts": filesOut,
  "src/generated/support.ts": supportOut,
  "src/generated/conversations.ts": conversationsOut,
  "src/generated/operations.ts": operations,
};
const stale = [];
for (const [file, content] of Object.entries(outputs)) {
  const url = new URL(file, root);
  if (check) {
    let current = "";
    try {
      current = readFileSync(url, "utf8");
    } catch {
      // missing
    }
    if (current !== content) stale.push(file);
  } else {
    mkdirSync(new URL(".", url), { recursive: true });
    writeFileSync(url, content);
  }
}
if (check && stale.length) {
  console.error(`generate: out of date with ${agents.file}, ${files.file}, ${support.file} and ${conversations.file}: ${stale.join(", ")}. Run \`npm run generate\`.`);
  process.exit(1);
}
const suffix = check ? " (check: up to date)" : "";
console.log(`generate: agents and evals ${agentOps.ops.length} operations, ${Object.keys(agents.spec.components.schemas).length} schemas, OpenAPI sha256 ${agents.sha}${suffix}`);
console.log(`generate: files ${fileOps.ops.length} operations, ${Object.keys(files.spec.components.schemas).length} schemas, OpenAPI sha256 ${files.sha}${suffix}`);
console.log(
  `generate: escalations and cases ${supportOps.ops.length} operations, ${Object.keys(support.spec.components.schemas).length} schemas, OpenAPI sha256 ${support.sha}${suffix}`,
);
console.log(
  `generate: conversations V2 ${conversationOps.ops.length} operations, ${Object.keys(conversations.spec.components.schemas).length} schemas, OpenAPI sha256 ${conversations.sha}${suffix}`,
);
