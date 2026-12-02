import { describe, expect, expectTypeOf, it } from "vitest";
import {
  ConflictError,
  NotFoundError,
  Platic,
  PlaticAbortError,
  PlaticUsageError,
  RateLimitError,
  ServiceUnavailableError,
  type EvalAssistanceRequestEvent,
  type EvalCancelResult,
  type EvalCheck,
  type EvalCompareWarning,
  type EvalEstimateWarning,
  type EvalLaunchResource,
  type EvalProfile,
  type EvalRunOutcome,
  type EvalRunSummary,
  type EvalScenarioContent,
  type EvalTrialEndReason,
  type EvalTrialEvent,
  type EvalVerdict,
  type EvalRunEstimate,
  type EvalSuiteResource,
  type EvalTrialDetail,
  type EvalRunParams,
  type UpdateEvalSuiteRequest,
} from "../../src/index.js";
import { dropped, fail, fakeFetch, ok, page } from "../unit/fake-fetch.js";

const startBody: EvalRunParams = { suiteId: "suite-1", versions: ["draft", "v3"] };
const suiteBody: UpdateEvalSuiteRequest = { name: "Checks", description: "", members: [{ scenarioId: "s1" }], archived: false };
const launch: EvalLaunchResource = {
  launchId: "launch-1",
  suiteId: "suite-1",
  suiteRevision: 1,
  suiteHash: "frozen-suite",
  trigger: "manual",
  status: "queued",
  createdAt: "2026-10-31T00:00:00Z",
  progress: { totalTrials: 2, finishedTrials: 0 },
  estimatedMaxMessages: 4,
  runs: [],
};
const estimate: EvalRunEstimate = {
  suiteId: "suite-1",
  suiteHash: "frozen-suite",
  versions: [{ versionId: "v3", number: 3, requested: ["draft", "v3"] }],
  totalTrials: 2,
  estimatedMaxMessages: 4,
  warnings: [],
};
const cancellation: EvalCancelResult = { launchId: "launch-1", status: "cancelling" };
const client = (fetch: typeof globalThis.fetch, maxRetries = 0) => new Platic({ apiKey: "synthetic-key", baseUrl: "https://api.example.test", fetch, maxRetries, retryDelayMs: 0 });

describe("eval resources preserve accepted work and safe retries", () => {
  it("construction, estimation and comparison never start a run or publish", async () => {
    const compared = { suiteId: "suite-1", comparable: false, versions: [], scenarios: [], warnings: [{ code: "missing_run", message: "No finished run", versionIds: ["v3"] }] };
    const { fetch, sent } = fakeFetch(ok(estimate), ok(compared));
    const p = client(fetch);
    expect(sent).toHaveLength(0);
    expectTypeOf(p.agents.evals.runs.estimate).returns.toEqualTypeOf<Promise<EvalRunEstimate>>();
    await expect(p.agents.evals.runs.estimate("a1", startBody)).resolves.toEqual(estimate);
    await expect(p.agents.evals.compare("a1", { suiteId: "suite-1", versions: ["v2", "v3"] })).resolves.toEqual(compared);
    expect(sent.map((r) => [r.method, r.url.pathname])).toEqual([
      ["POST", "/v1/agents/a1/evals/runs/estimate"],
      ["GET", "/v1/agents/a1/evals/compare"],
    ]);
    expect(sent.every((r) => r.headers["idempotency-key"] === undefined)).toBe(true);
  });

  it("runs one saved scenario with scenarioId, and refuses both or neither before sending", async () => {
    const { fetch, sent } = fakeFetch(ok({ ...estimate, suiteId: null }), ok(launch, 202));
    const p = client(fetch);
    await p.agents.evals.runs.estimate("a1", { scenarioId: "s1", versions: ["draft"] });
    await p.agents.evals.runs.start("a1", { scenarioId: "s1", versions: ["draft", "published"] });
    expect(sent.map((r) => r.body)).toEqual([
      { scenarioId: "s1", versions: ["draft"] },
      { scenarioId: "s1", versions: ["draft", "published"] },
    ]);
    const both = { suiteId: "suite-1", scenarioId: "s1", versions: ["draft"] } as unknown as EvalRunParams;
    const neither = { versions: ["draft"] } as unknown as EvalRunParams;
    await expect(p.agents.evals.runs.start("a1", both)).rejects.toBeInstanceOf(PlaticUsageError);
    await expect(p.agents.evals.runs.estimate("a1", neither)).rejects.toBeInstanceOf(PlaticUsageError);
    expect(sent).toHaveLength(2);
    // @ts-expect-error a launch takes a suite or a scenario, not both
    void p.agents.evals.runs.start("a1", { suiteId: "suite-1", scenarioId: "s1", versions: ["draft"] }).catch(() => undefined);
  });

  it("returns a queued 202 launch with empty runs after exactly one request, without polling", async () => {
    const { fetch, sent } = fakeFetch(ok(launch, 202));
    const p = client(fetch);
    expectTypeOf(p.agents.evals.runs.start).returns.toEqualTypeOf<Promise<EvalLaunchResource>>();
    await expect(p.agents.evals.runs.start("a1", startBody)).resolves.toEqual(launch);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.headers["idempotency-key"]).toMatch(/^platic-sdk-[0-9a-f-]{36}$/);
    await p.agents.evals.runs.start("a1", startBody);
    expect(sent[1]!.headers["idempotency-key"]).not.toBe(sent[0]!.headers["idempotency-key"]);
  });

  it("returns cancellation accepted, with no body and without claiming the launch has stopped", async () => {
    const { fetch, sent } = fakeFetch(ok(cancellation, 202));
    const p = client(fetch);
    expectTypeOf(p.agents.evals.runs.cancel).returns.toEqualTypeOf<Promise<EvalCancelResult>>();
    await expect(p.agents.evals.runs.cancel("a1", "launch-1")).resolves.toEqual(cancellation);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ method: "POST", body: undefined });
    expect(sent[0]!.headers["idempotency-key"]).toMatch(/^platic-sdk-/);
  });

  it("a transient launch failure repeats exactly the same keyed request, with no additional launch or GET", async () => {
    const { fetch, sent } = fakeFetch(fail(503, "EVAL_ENGINE_UNAVAILABLE"), fail(502, "TEMPORARILY_UNAVAILABLE"), ok(launch, 202));
    await expect(client(fetch, 2).agents.evals.runs.start("a1", startBody)).resolves.toEqual(launch);
    expect(sent).toHaveLength(3);
    expect(sent[1]).toEqual(sent[0]);
    expect(sent[2]).toEqual(sent[0]);
    expect(sent[0]!.headers["idempotency-key"]).toMatch(/^platic-sdk-[0-9a-f-]{36}$/);
  });

  it("a dropped launch answer retains the generated key on its bounded retry", async () => {
    const { fetch, sent } = fakeFetch(dropped(), ok(launch, 202));
    await expect(client(fetch, 1).agents.evals.runs.start("a1", startBody)).resolves.toEqual(launch);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(sent[0]!.headers["idempotency-key"]).toMatch(/^platic-sdk-[0-9a-f-]{36}$/);
  });

  it("the estimate is sent once and without a key: it is not retried", async () => {
    const { fetch, sent } = fakeFetch(fail(503, "EVAL_ENGINE_UNAVAILABLE"), ok(estimate));
    const p = client(fetch, 2);
    await expect(p.agents.evals.runs.estimate("a1", startBody)).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
  });

  it("a cancelled signal prevents even the first launch request", async () => {
    const { fetch, sent } = fakeFetch(ok(launch, 202));
    await expect(client(fetch).agents.evals.runs.start("a1", startBody, { signal: AbortSignal.abort() })).rejects.toBeInstanceOf(PlaticAbortError);
    expect(sent).toHaveLength(0);
  });

  it("replacing a suite is one PUT with a retry key, retried with the same request", async () => {
    const suite = { suiteId: "suite-1", ...suiteBody, members: [{ scenarioId: "s1", version: null, nTrials: null }], agentId: null, createdAt: "", updatedAt: "" };
    const { fetch, sent } = fakeFetch(dropped(), ok(suite));
    const p = client(fetch, 1);
    expectTypeOf(p.evals.suites.update).returns.toEqualTypeOf<Promise<EvalSuiteResource>>();
    await expect(p.evals.suites.update("suite-1", suiteBody)).resolves.toEqual(suite);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(sent[0]!.headers["if-match"]).toBeUndefined();
    expect(sent[0]!.headers["idempotency-key"]).toMatch(/^platic-sdk-/);
  });

  it("a suite that changed meanwhile is a ConflictError, never read or overwritten", async () => {
    const { fetch, sent } = fakeFetch(fail(409, "CONFLICT", "The resource changed while it was being saved; try again"));
    const error = await client(fetch, 2)
      .evals.suites.update("suite-1", suiteBody)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error).toMatchObject({ request: { operation: "updateEvalSuite", attempts: 1 } });
    expect(sent).toHaveLength(1);
  });

  it("on-publish configuration is one guarded write, outside publication and launches", async () => {
    const setting = { suiteIds: ["suite-1"], updatedAt: null };
    const { fetch, sent } = fakeFetch(ok(setting));
    await expect(client(fetch).agents.evals.onPublish.set("a1", { suiteIds: ["suite-1"] })).resolves.toEqual(setting);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ method: "PUT", body: { suiteIds: ["suite-1"] } });
    expect(sent[0]!.url.pathname).toBe("/v1/agents/a1/evals/on-publish");
  });

  it("lazily paginates existing runs and preserves suite/version filters on the next page", async () => {
    const run1 = { runId: "run-1" },
      run2 = { runId: "run-2" };
    const { fetch, sent } = fakeFetch(page([run1], "next +/"), page([run2], null));
    const iterator = client(fetch).agents.evals.runs.iterate("a1", { suiteId: "suite-1", versionId: "v3", limit: 1 });
    expect(sent).toHaveLength(0);
    expect((await iterator.next()).value).toEqual(run1);
    expect(sent).toHaveLength(1);
    expect((await iterator.next()).value).toEqual(run2);
    expect((await iterator.next()).done).toBe(true);
    expect(sent).toHaveLength(2);
    expect(sent.map((r) => Object.fromEntries(r.url.searchParams))).toEqual([
      { suiteId: "suite-1", versionId: "v3", limit: "1" },
      { suiteId: "suite-1", versionId: "v3", limit: "1", pageToken: "next +/" },
    ]);
    expect(sent.every((r) => r.method === "GET")).toBe(true);
  });

  it("returns real trial event shapes unchanged, including tool calls and handoffs", async () => {
    const trial: EvalTrialDetail = {
      runId: "r1",
      trialId: "t1",
      scenarioId: "s1",
      scenarioVersion: 1,
      status: "passed",
      currentTurn: 2,
      note: null,
      explanation: null,
      endReason: "script_end",
      assistanceAvailable: false,
      verdicts: [{ check: "tool_called:lookup", severity: "must", passed: true, reason: "Called lookup", eventIds: ["e1"] }],
      events: [
        { eventId: "e0", seq: 0, turn: 0, type: "message", role: "user", text: "Hello" },
        { eventId: "e1", seq: 1, turn: 0, type: "tool_call", name: "lookup", args: {}, result: { found: true }, error: null, round: 0, callIndex: 0 },
        { eventId: "e2", seq: 2, turn: 1, type: "handoff", fromAgent: "root", toAgent: "support", payload: { reason: "billing" } },
        { eventId: "e3", seq: 3, turn: 1, type: "state_change", key: "finished", old: false, new: true },
      ],
    };
    const { fetch, sent } = fakeFetch(ok(trial));
    expectTypeOf(client(fetch).agents.evals.runs.trial).returns.toEqualTypeOf<Promise<EvalTrialDetail>>();
    await expect(client(fetch).agents.evals.runs.trial("a1", "l1", "r1", "t1")).resolves.toEqual(trial);
    expect(sent).toHaveLength(1);
  });

  it("lists the platform's profiles in one read", async () => {
    const profiles = [{ profileId: "general", version: 1, title: "General" }] as unknown as EvalProfile[];
    const { fetch, sent } = fakeFetch(ok(profiles));
    expectTypeOf(client(fetch).evals.profiles.list).returns.toEqualTypeOf<Promise<EvalProfile[]>>();
    await expect(client(fetch).evals.profiles.list()).resolves.toEqual(profiles);
    expect(sent.map((r) => [r.method, r.url.pathname, r.headers["idempotency-key"]])).toEqual([["GET", "/v1/evals/profiles", undefined]]);
  });

  it("archives a scenario with one keyed POST without body, and shows which suites still list it", async () => {
    const archived = { scenarioId: "s1", version: 2, scope: "workspace", status: "archived", proposedBy: "user", contentHash: "h", scenario: {} };
    const { fetch, sent } = fakeFetch(ok(archived));
    await expect(client(fetch).evals.scenarios.archive("s1")).resolves.toEqual(archived);
    expect(sent[0]).toMatchObject({ method: "POST", body: undefined });
    expect(sent[0]!.headers["idempotency-key"]).toMatch(/^platic-sdk-/);
    expect(sent[0]!.url.pathname).toBe("/v1/evals/scenarios/s1/archive");

    const inUse = await client(fakeFetch(fail(409, "EVAL_SCENARIO_IN_USE", "In 2 suites", { suiteIds: ["suite-1", "suite-2"] })).fetch)
      .evals.scenarios.archive("s1")
      .catch((e: unknown) => e);
    expect(inUse).toBeInstanceOf(ConflictError);
    expect(inUse).toMatchObject({ code: "EVAL_SCENARIO_IN_USE", status: 409, suiteIds: ["suite-1", "suite-2"], request: { attempts: 1 } });

    const readonly = await client(fakeFetch(fail(409, "EVAL_SCENARIO_READONLY", "Platform scenario")).fetch)
      .evals.scenarios.archive("s1")
      .catch((e: unknown) => e);
    expect(readonly).toBeInstanceOf(ConflictError);
    expect(readonly).toMatchObject({ code: "EVAL_SCENARIO_READONLY", suiteIds: null });
  });

  it("replaces a suite without its description, and links, keeps or unlinks its agent", async () => {
    const suite: EvalSuiteResource = {
      suiteId: "suite-1",
      name: "Checks",
      description: "Pruebas de ventas",
      members: [{ scenarioId: "s1", version: null, nTrials: null }],
      agentId: null,
      archived: false,
      createdAt: "2026-11-01T00:00:00Z",
      updatedAt: "2026-11-01T00:00:00Z",
    };
    const { fetch, sent } = fakeFetch(ok(suite));
    const p = client(fetch);
    await p.evals.suites.update("suite-1", { name: "Checks", members: [{ scenarioId: "s1" }], archived: false });
    await p.evals.suites.update("suite-1", { name: "Checks", members: [{ scenarioId: "s1" }], archived: false, agentId: null });
    await p.evals.suites.create({ name: "Checks", agentId: "a1", members: [{ scenarioId: "s1" }] });
    expect(sent.map((r) => r.body)).toEqual([
      { name: "Checks", members: [{ scenarioId: "s1" }], archived: false },
      { name: "Checks", members: [{ scenarioId: "s1" }], archived: false, agentId: null },
      { name: "Checks", agentId: "a1", members: [{ scenarioId: "s1" }] },
    ]);
    expect(sent.every((r) => r.headers["if-match"] === undefined)).toBe(true);
  });

  it("filters runs by draft, published or an exact vN", async () => {
    const { fetch, sent } = fakeFetch(page([], null));
    const p = client(fetch);
    for (const versionId of ["draft", "published", "v3"]) await p.agents.evals.runs.list("a1", { versionId });
    expect(sent.map((r) => r.url.searchParams.get("versionId"))).toEqual(["draft", "published", "v3"]);
  });

  it("types a scenario that requires help, the estimate's warnings, run outcomes and a trial's help request", async () => {
    const content: EvalScenarioContent = {
      scenarioId: "pide-ayuda",
      title: "Pide hablar con una persona",
      type: "persona",
      user: { goal: "Hablar con una persona del equipo" },
      expect: {
        checks: [
          { kind: "assistance_requested", expected: true },
          { kind: "tool_called", tool: "crm", argsInclude: { agentId: "a-ventas" } },
        ],
      },
      run: { nTrials: 3 },
    };
    const { fetch, sent } = fakeFetch(ok({ scenarioId: "pide-ayuda", version: 1 }, 201));
    await client(fetch).evals.scenarios.create({ scenario: content });
    expect(sent[0]!.body).toEqual({ scenario: content });
    // @ts-expect-error state_equals is retired: the agent runs its real tools
    const retired: EvalCheck = { kind: "state_equals", key: "k", value: 1 };
    expect(retired.kind).toBe("state_equals");

    const warnings: EvalEstimateWarning[] = [
      { code: "assistance_disabled", versionId: "v3", scenarioIds: ["pide-ayuda"] },
      { code: "too_many_trials", limit: 200 },
    ];
    const disabled = warnings.filter((w): w is Extract<EvalEstimateWarning, { code: "assistance_disabled" }> => w.code === "assistance_disabled");
    expect(disabled.flatMap((w) => w.scenarioIds)).toEqual(["pide-ayuda"]);

    const outcomes: Array<EvalRunSummary["outcome"]> = ["passed", "failed", "inconclusive", null];
    expectTypeOf<EvalRunOutcome>().toEqualTypeOf<"passed" | "failed" | "inconclusive">();
    expectTypeOf<EvalRunSummary["erroredTrials"]>().toEqualTypeOf<number>();
    expectTypeOf<EvalTrialEndReason>().toEqualTypeOf<"script_end" | "customer_stop" | "max_turns" | "assistance_requested" | "cancelled" | "error">();
    expect(outcomes).toHaveLength(4);

    const help: EvalAssistanceRequestEvent = {
      eventId: "e4",
      seq: 4,
      turn: 2,
      type: "assistance_request",
      source: "guardrail",
      reason: "Pide una persona",
      waitingMessage: "Te comunico con alguien",
    };
    const events: EvalTrialEvent[] = [help, { eventId: "e5", seq: 5, turn: 2, type: "message", role: "agent", text: help.waitingMessage }];
    expect(events.find((event): event is EvalAssistanceRequestEvent => event.type === "assistance_request")?.waitingMessage).toBe("Te comunico con alguien");
    const verdict: EvalVerdict = { check: "assistance_requested", severity: "must", passed: false, reason: "La versión probada no tiene activada la asistencia.", eventIds: [] };
    expect(verdict.eventIds).toEqual([]);
    expectTypeOf<EvalRunSummary["passed"]>().toEqualTypeOf<boolean | null>();
    const compared: EvalCompareWarning = { code: "errored_trials", message: "v2 had errored trials", versionIds: ["v2"] };
    expect(compared.code).toBe("errored_trials");
  });

  for (const [code, status, Class] of [
    ["EVAL_VERSION_NOT_FOUND", 404, NotFoundError],
    ["EVAL_NOT_FOUND", 404, NotFoundError],
    ["EVAL_CONFLICT", 409, ConflictError],
    ["EVAL_SUITE_STALE", 409, ConflictError],
    ["EVAL_CAPACITY", 429, RateLimitError],
    ["EVAL_ENGINE_UNAVAILABLE", 503, ServiceUnavailableError],
  ] as const) {
    it(`preserves ${status} ${code} through an eval launch, without hiding it`, async () => {
      const { fetch, sent } = fakeFetch(fail(status, code, "Server refused launch"));
      const error = await client(fetch)
        .agents.evals.runs.start("a1", startBody)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Class);
      expect(error).toMatchObject({ code, status, request: { operation: "startEvalRun", attempts: 1 } });
      expect(sent).toHaveLength(1);
    });
  }
});
