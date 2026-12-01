import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CASE_SWEEP_SOURCES,
  CASE_WEBHOOK_EVENTS,
  type AgentEscalationLinkChange,
  type AgentEscalationLinks,
  type Case,
  type CaseConversationOutcome,
  type CaseDiscardWarnedEvent,
  type CaseEvent,
  type CaseOpened,
  type CaseRecord,
  type CaseWebhookConversationOutcome,
  type CaseWebhookPayloadOf,
  type CloseCaseResult,
  type CommentThread,
  type ConversationCases,
  type ConversationCaseSummary,
  type ConversationSummary,
  type Escalation,
  type Post,
  type UntakenDiscardHours,
  type WebhookEventOf,
} from "../../src/index.js";
import { supportOperations } from "../../src/generated/operations.js";
import { policyOf, type OperationId } from "../../src/core/operations.js";

/*
 * What the SDK takes from openapi/support-v1.json beyond the operation table (test/contract/openapi.test.ts) and the
 * requests (test/contract/requests.test.ts): the shapes of the answers, the retry policy of each operation, and the
 * case events among the webhook events.
 */

const spec = JSON.parse(readFileSync(new URL("../../openapi/support-v1.json", import.meta.url), "utf8"));

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const types: [
  Same<CaseOpened["conversation"], CaseConversationOutcome>,
  Same<CloseCaseResult["conversation"], CaseConversationOutcome>,
  Same<ConversationSummary["cases"], ConversationCases>,
  Same<Post["cases"], ConversationCases>,
  Same<CommentThread["cases"], ConversationCases>,
  Same<ConversationCases, Required<ConversationCaseSummary>>,
  Same<ConversationCases["releasedAt"], string | null>,
  "keys" extends keyof ConversationCases ? false : true,
  // No concurrency outside: no version on an escalation, no revision on a case or its events, no ETags in an agent's answers.
  "version" extends keyof Escalation ? false : true,
  "revision" extends keyof Case ? false : true,
  "revision" extends keyof CaseEvent ? false : true,
  "etag" | "revision" extends keyof AgentEscalationLinks["publication"] ? false : true,
  "etag" | "revision" extends keyof AgentEscalationLinkChange["publication"]["publication"] ? false : true,
  // What is sent to webhooks keeps it, without emails.
  "revision" extends keyof CaseRecord ? true : false,
  "ownersAddedEmails" extends keyof CaseWebhookConversationOutcome ? false : true,
  // Case events are webhook events.
  Same<WebhookEventOf<"case.closed">["data"]["conversation"], CaseWebhookConversationOutcome>,
  // The untaken discard: its times, its warning in the log and in `case.updated`.
  Same<UntakenDiscardHours, 24 | 48 | 72 | 168>,
  Same<CaseDiscardWarnedEvent["data"], { discardAt: string; ownerIds: string[] }>,
  Same<NonNullable<CaseWebhookPayloadOf<"case.updated">["changes"]["discardWarnedAt"]>, { before: string | null; after: string | null }>,
] = [true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true];
void types;

describe("support-v1.json, as the SDK reads it", () => {
  const success = (path: string, method: string, status = "200") => spec.paths[path][method].responses[status].content["application/json"].schema;

  it("answers lists in data, and the page of cases with nextPageToken beside it", () => {
    expect(success("/v1/escalations", "get").properties.data).toMatchObject({ type: "array" });
    expect(success("/v1/cases/{caseId}/events", "get").properties.data).toMatchObject({ type: "array" });
    expect(success("/v1/cases", "get").required.sort()).toEqual(["data", "nextPageToken", "status"]);
    expect(supportOperations.listCases.paged).toBe(true);
    expect(Object.values(supportOperations).filter((op) => op.paged)).toHaveLength(1);
  });

  it("connects and disconnects an agent's escalations", () => {
    expect(spec.paths["/v1/agents/{agentId}/escalations/{escalationId}"].put.operationId).toBe("connectAgentEscalation");
    expect(spec.paths["/v1/agents/{agentId}/escalations/{escalationId}"].delete.operationId).toBe("disconnectAgentEscalation");
    expect(supportOperations.disconnectAgentEscalation.statuses).toEqual([200, 204]);
  });

  it("opening, taking and closing answer the same conversation outcome", () => {
    const expected = ["conversationId", "threadId", "openCount", "operationBefore", "operation", "operationChanged", "ownersAdded", "post", "ownersAddedEmails"].sort();
    const schemas = spec.components.schemas;
    const opened = schemas.OpenCaseResult.anyOf.find((part: any) => part.properties.result.const === "opened");
    expect(opened.required).toContain("conversation");
    for (const outcome of [opened.properties.conversation, schemas.AcceptCaseResult.properties.conversation, schemas.CloseCaseResult.properties.conversation]) {
      expect([...outcome.required].sort()).toEqual(expected);
      expect([...outcome.properties.post.anyOf[0].required].sort()).toEqual([
        "assistanceThreadsCount",
        "operation",
        "operationBefore",
        "operationChanged",
        "ownersAdded",
        "ownersAddedEmails",
      ]);
    }
  });

  it("the cases summary of a conversation has releasedAt, the untaken ones and attention, and no keys", () => {
    const summary = spec.components.schemas.ConversationCaseSummary;
    expect(Object.keys(summary.properties).sort()).toEqual(["attention", "oldestOpenAt", "open", "openCount", "openIds", "releasedAt", "topPriority", "untakenCount"]);
    expect(summary.additionalProperties).toBe(false);
  });

  it("an escalation's fields may be the contact's, its agent has a wait message, and it may refuse manual cases", () => {
    const schemas = spec.components.schemas;
    for (const name of ["EscalationInput", "EscalationPatch", "Escalation"]) {
      const field = schemas[name].properties.fields.items.properties;
      const kinds = (schema: any) => schema.anyOf.map((part: any) => part.type);
      const waitMessage = schemas[name].properties.agent.properties.waitMessage;
      expect([name, kinds(field.customFieldId), field.sync.enum]).toEqual([name, ["string", "null"], ["fill_empty", "overwrite"]]);
      expect([name, kinds(waitMessage), waitMessage.anyOf[0].maxLength]).toEqual([name, ["string", "null"], 500]);
      expect([name, schemas[name].properties.allowManual.type]).toEqual([name, "boolean"]);
    }
    const results = schemas.OpenCaseResult.anyOf;
    const required = (result: string) => results.find((part: any) => part.properties.result.const === result).required;
    expect(required("manual_not_allowed")).toEqual(["result", "escalationId"]);
    expect(required("duplicate_open")).toEqual(["result", "caseId", "folio", "conversationId"]);
    expect(required("escalation_not_linked")).toEqual(["result", "escalationId", "reason"]);
  });

  it("a case says where else it goes on, and a note may say which conversation it came through", () => {
    const schemas = spec.components.schemas;
    for (const name of ["Case", "CaseRecord"]) {
      expect([name, schemas[name].properties.relatedConversationIds.maxItems]).toEqual([name, 20]);
      expect([name, schemas[name].required]).not.toContain("relatedConversationIds");
      expect([name, schemas[name].required]).toEqual([name, expect.arrayContaining(["escalationId", "escalationSnapshot"])]);
    }
    expect(schemas.AddCaseNoteCommand.properties.viaConversationId.type).toBe("string");
    expect(schemas.AddCaseNoteCommand.required).toEqual(["text"]);
  });

  it("an agent's assistance is only enabled and escalations: no request types and no wait message of its own", () => {
    const types = readFileSync(new URL("../../src/generated/types.ts", import.meta.url), "utf8");
    expect(types).not.toMatch(/requestTypes|waitMessage/);
    expect(types).not.toMatch(/Deprecated:/);
  });

  it("an escalation discards what nobody takes, on by default at 3 days, and the case says when and when it warns", () => {
    const schemas = spec.components.schemas;
    for (const name of ["EscalationInput", "Escalation"]) {
      const hours = schemas[name].properties.lifecycle.properties.untakenDiscardHours;
      expect([name, hours.anyOf[0].enum, hours.default]).toEqual([name, [24, 48, 72, 168], 72]);
    }
    for (const name of ["Case", "CaseRecord"]) {
      for (const field of ["discardAt", "discardWarnAt", "discardWarnedAt"]) {
        expect([name, field, schemas[name].properties[field].default]).toEqual([name, field, null]);
      }
    }
    expect(CASE_SWEEP_SOURCES).toEqual({
      discardWarned: "system.case.discard_warned",
      discarded: "system.case.discarded",
      expired: "system.case.expired",
    });
  });

  it("lists the five case.* webhook events", () => {
    expect([...CASE_WEBHOOK_EVENTS]).toEqual(spec.components.schemas.CaseWebhookPayload.anyOf.map((part: any) => part.properties.event.const));
  });

  it("retries each operation as the API does: keyed creations and connections, idempotent transitions, notes and escalation changes once", () => {
    const policies = Object.fromEntries((Object.keys(supportOperations) as OperationId[]).map((id) => [id, policyOf(id).retry]));
    expect(policies).toEqual({
      listEscalations: "idempotent",
      createEscalation: "key",
      getEscalation: "idempotent",
      updateEscalation: "once",
      archiveEscalation: "idempotent",
      listCases: "idempotent",
      openCase: "key",
      getCase: "idempotent",
      updateCase: "idempotent",
      acceptCase: "idempotent",
      addCaseNote: "once",
      closeCase: "idempotent",
      listCaseEvents: "idempotent",
      listAgentEscalations: "idempotent",
      connectAgentEscalation: "key",
      disconnectAgentEscalation: "key",
    });
  });
});
