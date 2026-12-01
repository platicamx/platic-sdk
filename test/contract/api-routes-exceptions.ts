/*
 * What test/contract/api-routes.test.ts allows between openapi/routes-v1.json (every route the API serves under
 * /v1) and the SDK's operations. Routes are written `METHOD /path`, with the API's parameter names; the test compares
 * them by method and path, whatever the parameters are called.
 */

/** Audiences of routes-v1.json the SDK leaves out entirely. */
export const AUDIENCES_LEFT_OUT: Record<string, string> = {
  deprecated: "Superseded by the agent's draft, versions and files (agents.draft, agents.files, agents.subagents); kept by the API for older clients.",
  humanOnly: "Creating and revoking API keys needs a person signed in to Platica, not an API key.",
};

/**
 * Public routes the API added to contacts and campaigns before the copy of routes-v1.json of
 * 2026-11-25 (searching and tagging contacts, contact notes, removing part of a campaign's
 * audience, a send preview, campaign goals, report, funnel and run export). Their contracts are not written in the SDK
 * yet: call them over HTTP until they are.
 */
const NOT_COVERED_YET = "Not covered by the SDK yet: newer routes of contacts and campaigns, without a typed contract here.";

/** Public routes the SDK has no method for, and why. */
export const PUBLIC_ROUTES_LEFT_OUT: Record<string, string> = {
  "POST /v1/agents/{agentId}/tools": "The earlier way to connect a tool (the tool in the body, 409 when connected): agents.tools.connect uses PUT /v1/agents/{agentId}/tools/{toolId}.",
  "POST /v1/tools/mcp/{mcpId}/refresh": "The earlier name of POST /v1/tools/mcp/{mcpId}/test, served by the same handler: tools.mcp.test.",
  "POST /v1/tools/mcp/preview": "Removed: always answers 410 PREVIEW_REMOVED. Save the server with tools.mcp.create and check it with tools.mcp.test.",
  "GET /v1/docs": "The same handler as GET /v1/docs/search: docs.search.",
  "POST /v1/clients/search": NOT_COVERED_YET,
  "POST /v1/clients/tags": NOT_COVERED_YET,
  "GET /v1/clients/{identifier}/notes": NOT_COVERED_YET,
  "POST /v1/clients/{identifier}/notes": NOT_COVERED_YET,
  "POST /v1/conversations/{conversationId}/tags": "Superseded by PUT and PATCH /v2/conversations/{conversationId}/tags (conversations.tags.set and update); the API keeps the V1 route for older clients.",
  "PATCH /v1/conversations/{conversationId}": "Superseded by the V2 actions (conversations.update, assignees, finish, archive, reopen and setSpam); the API keeps the V1 route for older clients.",
  "POST /v1/conversations/{conversationId}/pause": "Superseded by POST /v2/conversations/{conversationId}/pause (conversations.pause); the API keeps the V1 route for older clients.",
  "POST /v1/conversations/{conversationId}/resume": "Superseded by POST /v2/conversations/{conversationId}/resume and /wait (conversations.resume and wait); the API keeps the V1 route for older clients.",
  "GET /v1/conversations": "Superseded by GET /v2/conversations (conversations.list and iterate, openapi/conversations-v2.json); the API keeps the V1 read for older clients.",
  "GET /v1/conversations/{conversationId}": "Superseded by GET /v2/conversations/{conversationId} and its /messages (conversations.get and conversations.messages); the API keeps the V1 read for older clients.",
  "POST /v1/campaigns/{campaignId}/audience/remove": NOT_COVERED_YET,
  "POST /v1/campaigns/{campaignId}/send/preview": NOT_COVERED_YET,
  "GET /v1/campaigns/{campaignId}/goals": NOT_COVERED_YET,
  "POST /v1/campaigns/{campaignId}/goals": NOT_COVERED_YET,
  "PATCH /v1/campaigns/{campaignId}/goals/{goalId}": NOT_COVERED_YET,
  "GET /v1/campaigns/{campaignId}/report": NOT_COVERED_YET,
  "GET /v1/campaigns/{campaignId}/funnel": NOT_COVERED_YET,
  "POST /v1/campaigns/{campaignId}/runs/{runId}/export": NOT_COVERED_YET,
};

/**
 * Pending in routes-v1.json: routes the API serves that the vendored file does not list yet. Each one must be
 * missing from the file; once a newer file lists it, the test fails until it is removed from here. None today.
 */
export const PENDING_IN_ROUTES_FILE: Record<string, string> = {};
