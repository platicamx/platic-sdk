import { describe, expect, it } from "vitest";
import { EvalRunTimeoutError, Platic, PlaticAbortError, PlaticUsageError, type ClientOptions } from "../../src/index.js";
import { fakeFetch, json } from "./fake-fetch.js";

const fast: Partial<ClientOptions> = { retryDelayMs: 1, maxRetryDelayMs: 50 };
const client = (fetchImpl: typeof fetch) => new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, ...fast });

const agentId = "agent 1";
const launchId = "launch_1";

function launch(status: "queued" | "running" | "completed" | "cancelled") {
  const finished = status === "completed" || status === "cancelled";
  return {
    launchId,
    suiteId: "suite_1",
    suiteRevision: 1,
    suiteHash: "h",
    trigger: "manual",
    status,
    createdAt: "2026-11-01T00:00:00.000Z",
    progress: { totalTrials: 1, finishedTrials: finished ? 1 : 0 },
    estimatedMaxMessages: 1,
    runs: [
      {
        runId: "run_1",
        launchId,
        suiteId: "suite_1",
        versionId: "v2",
        number: 2,
        requested: ["draft"],
        trigger: "manual",
        status,
        outcome: status === "completed" ? "passed" : null,
        passed: status === "completed" ? true : null,
        pass1: status === "completed" ? 1 : null,
        erroredTrials: 0,
        progress: { totalTrials: 1, finishedTrials: finished ? 1 : 0 },
        createdAt: "2026-11-01T00:00:00.000Z",
      },
    ],
    trials: [],
  };
}

describe("agents.evals.runs.wait", () => {
  it("reads the launch until it ends and returns it", async () => {
    const { fetch, sent } = fakeFetch(
      json(200, { status: "success", data: launch("queued") }),
      json(200, { status: "success", data: launch("running") }),
      json(200, { status: "success", data: launch("completed") }),
    );
    const done = await client(fetch).agents.evals.runs.wait(agentId, launchId, { intervalMs: 5 });
    expect(done).toMatchObject({ status: "completed", runs: [{ outcome: "passed" }] });
    expect(sent).toHaveLength(3);
    expect(sent.every((r) => r.method === "GET" && r.url.pathname === `/v1/agents/agent%201/evals/runs/${launchId}`)).toBe(true);
  });

  it("returns a cancelled launch instead of throwing", async () => {
    const { fetch } = fakeFetch(json(200, { status: "success", data: launch("cancelled") }));
    await expect(client(fetch).agents.evals.runs.wait(agentId, launchId)).resolves.toMatchObject({ status: "cancelled" });
  });

  it("gives up after timeoutMs with the last state, and never cancels the launch", async () => {
    const { fetch, sent } = fakeFetch(json(200, { status: "success", data: launch("running") }));
    const error = (await client(fetch)
      .agents.evals.runs.wait(agentId, launchId, { intervalMs: 5, timeoutMs: 40 })
      .catch((e: unknown) => e)) as EvalRunTimeoutError;
    expect(error).toBeInstanceOf(EvalRunTimeoutError);
    expect(error).toMatchObject({ agentId, launchId, lastLaunch: { status: "running" } });
    expect(error.waitedMs).toBeGreaterThanOrEqual(40);
    expect(sent.length).toBeGreaterThan(1);
    expect(sent.every((r) => r.method === "GET")).toBe(true);
  });

  it("stops at once when the signal aborts", async () => {
    const { fetch } = fakeFetch(json(200, { status: "success", data: launch("queued") }));
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 20);
    const error = await client(fetch)
      .agents.evals.runs.wait(agentId, launchId, { intervalMs: 1_000, signal: controller.signal })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PlaticAbortError);
  });

  it("refuses a wait that is not a positive number", async () => {
    const { fetch, sent } = fakeFetch(json(200, { status: "success", data: launch("completed") }));
    await expect(client(fetch).agents.evals.runs.wait(agentId, launchId, { timeoutMs: -1 })).rejects.toBeInstanceOf(PlaticUsageError);
    expect(sent).toHaveLength(0);
  });
});

describe("agents.evals.runs.estimate and start", () => {
  it("take a readonly list of versions and send it as an array", async () => {
    const versions = ["draft", "published", "v3"] as const;
    const { fetch, sent } = fakeFetch(
      json(200, { status: "success", data: { suiteId: "suite_1", suiteHash: "h", versions: [], estimatedTrials: 3, estimatedMaxMessages: 3, warnings: [] } }),
      json(202, { status: "success", data: { launchId, suiteId: "suite_1", status: "queued", runs: [] } }),
    );
    await client(fetch).agents.evals.runs.estimate(agentId, { suiteId: "suite_1", versions });
    const started = await client(fetch).agents.evals.runs.start(agentId, { suiteId: "suite_1", versions });
    expect(started.launchId).toBe(launchId);
    expect(sent.map((r) => r.body)).toEqual([
      { suiteId: "suite_1", versions: ["draft", "published", "v3"] },
      { suiteId: "suite_1", versions: ["draft", "published", "v3"] },
    ]);
    // The estimate changes nothing and is never retried; the start carries a retry key so a retry never launches twice.
    expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
    expect(sent[1]!.headers["idempotency-key"]).toMatch(/^platic-sdk-/);
  });
});
