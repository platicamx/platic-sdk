import { describe, expect, it } from "vitest";
import { Platic } from "../../src/index.js";
import { operations, type OperationId } from "../../src/core/operations.js";
import { loadSdkOperations, operationsTable } from "../../scripts/sdk-operations-lib.mjs";
import { sdkOperations } from "./sdk-operations.js";
import { fakeFetch, json, noContent, ok, page, type SentRequest } from "../unit/fake-fetch.js";

/**
 * The table of operations (scripts/sdk-operations.mjs): one entry per HTTP operation, its `sdk` method exists on the
 * client, and its `example`, the exact code the table shows, sends that operation.
 */
const root = new URL("../../", import.meta.url);
const ids = Object.keys(operations) as OperationId[];

/** The operation a request is for: literal segments win over parameters (`/v1/webhooks/events`). */
const routes = ids
  .map((id) => {
    const op = operations[id];
    const pattern = new RegExp(`^${op.path.replace(/\{\w+\}/g, "[^/]+")}$`);
    return { id, method: op.method, pattern, params: op.pathParams.length };
  })
  .sort((x, y) => x.params - y.params);
const routeOf = (request: SentRequest) => routes.find((r) => r.method === request.method && r.pattern.test(request.url.pathname))?.id;

const FILE = { fileId: "file_123", title: "Catalog", lifecycle: "available" };
const ACCEPTED = { accepted: true, fileId: "file_123", uploadId: "upload_123", link: null, statusUrl: "/v1/files/file_123/jobs/upload_123" };

/** A fake API good enough for every example: the shape each method reads, `{ marker }` otherwise. */
function api(request: SentRequest): Response {
  if (request.url.host === "storage.googleapis.com") return new Response(null, { status: 200 });
  const id = routeOf(request);
  if (!id) return json(404, { code: 404, error: "Not Found" });
  const op = operations[id];
  switch (id) {
    case "listTools":
    case "listApiTools":
    case "listMcpServers":
    case "listFunctions":
    case "listWebhooks":
    case "listChannels":
    case "listTags":
    case "listWorkspaces":
    case "searchDocs":
      return ok([]);
    case "sendChat":
      return ok({ status: "completed", id: "doc_123", conversationId: "chat_123", messages: [{ id: "m1", role: "assistant", content: "Hi", contentType: "text" }] });
    case "getFile":
      return ok({ ...FILE, affectedAgents: { data: [], nextPageToken: null, total: 0, confirmationToken: "tok" } });
    case "createUpload":
      return json(202, {
        status: "success",
        data: ACCEPTED,
        upload: { method: "PUT", sessionUri: "https://storage.googleapis.com/upload/o?upload_id=x", admissionExpiresAt: "2026-11-01T01:00:00.000Z" },
      });
    case "attachFile":
      return ok({ agentId: "agent_123", fileId: "file_123", state: "active" }, 201);
    case "listClients":
    case "listClientConversations":
      return json(200, { workspaces: [] });
    case "listWhatsAppTemplates":
      return ok([]);
    case "listCustomFields":
      return json(200, { status: "success", data: [], defaultFields: [] });
    case "getClient":
      return ok({ id: "client_123" });
    case "createWhatsAppTemplate":
    case "updateWhatsAppTemplate":
      return ok({ name: "order_update", status: "PENDING" }, op.statuses[0]);
    case "listScheduledMessages":
      return json(200, { messages: [], count: 0 });
    case "previewCampaignSend":
      return ok({ confirmation: "confirmation_123", requiere_autorizacion: false, resumen: "3 recipients" });
    case "listCampaignGoals":
      return ok({ goals: [] });
    case "getDraft":
      return ok({ config: { schedule: { serviceHours: {}, outOfServiceBehavior: "queue" } } });
  }
  if (op.statuses[0] === 204) return noContent();
  if (op.paged) return page([]);
  return ok({ marker: id }, op.statuses[0]);
}

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (...args: string[]) => (platic: Platic) => Promise<void>;
const resolveMethod = (platic: Platic, path: string) => path.split(".").reduce<unknown>((at, name) => (at as Record<string, unknown> | undefined)?.[name], platic);

describe("the table of operations", async () => {
  const table = await loadSdkOperations(root);

  it("has one entry per HTTP operation, in the order of the operations", () => {
    expect(Object.keys(sdkOperations).sort()).toEqual([...ids].sort());
    const rows = operationsTable(operations, table);
    expect(rows).toHaveLength(ids.length);
    expect(rows.map((row) => `${row.method} ${row.path}`)).toEqual(ids.map((id) => `${operations[id].method} ${operations[id].path}`));
    for (const row of rows) expect(Object.keys(row)).toEqual(["method", "path", "sdk", "example"]);
  });

  it("refuses a table that misses or invents an operation", () => {
    const { listAgents: _dropped, ...rest } = table;
    expect(() => operationsTable(operations, rest)).toThrow(/missing listAgents/);
    expect(() => operationsTable(operations, { ...table, nope: { sdk: "x", example: "" } })).toThrow(/unknown nope/);
  });

  for (const id of ids) {
    it(`${id}: ${operations[id].method} ${operations[id].path}`, async () => {
      const { sdk, example } = table[id]!;
      const { fetch, sent } = fakeFetch(api);
      const platic = new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch });
      expect(typeof resolveMethod(platic, sdk)).toBe("function");
      expect(example).toContain(`platic.${sdk}(`);
      expect(example).not.toMatch(/ifMatch|idempotencyKey|\betag|revision/i);
      await new AsyncFunction("platic", example)(platic);
      expect(sent.map(routeOf)).toContain(id);
    });
  }
});
