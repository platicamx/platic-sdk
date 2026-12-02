import { positive, type CallOptions, type Transport } from "../core/http.js";
import { EvalRunTimeoutError, PlaticUsageError, type RequestInfo } from "../core/errors.js";
import { paginate, type ListParams, type Page } from "../core/pagination.js";
import type {
  CreateEvalSuiteRequest,
  EvalCancelResult,
  EvalCompareResult,
  EvalLaunchDetail,
  EvalLaunchResource,
  EvalOnPublishResource,
  EvalRunEstimate,
  EvalScenarioResource,
  EvalSuiteResource,
  EvalTrialDetail,
  ListEvalProfilesData,
  ListEvalRunsData,
  SetEvalOnPublishRequest,
  StartEvalRunRequest,
  UpdateEvalSuiteRequest,
} from "../generated/types.js";

/**
 * A version of the agent to test: `"draft"`, `"published"` or an exact version such as `"v3"` (the `versionId` of
 * `agent.draft`, `agent.publication` or a `versions` item).
 */
export type EvalVersionRef = "draft" | "published" | (string & {});

/** Filters of a run list. */
export interface ListEvalRunsParams extends ListParams {
  /** Only runs of this version. */
  versionId?: EvalVersionRef;
  suiteId?: string;
}

/**
 * What `estimate` and `start` run, and against which one to four versions: exactly one of `suiteId` (every active
 * scenario of a suite) or `scenarioId` (one active saved scenario). A launch of one scenario has `suiteId` `null`.
 */
export type EvalRunParams =
  { suiteId: string; scenarioId?: never; versions: readonly EvalVersionRef[] } | { scenarioId: string; suiteId?: never; versions: readonly EvalVersionRef[] };

/** Two to four versions, compared without starting any run. */
export interface CompareEvalParams {
  suiteId: string;
  versions: readonly EvalVersionRef[];
}

/** How `agents.evals.runs.wait` reads a launch until it ends. */
export interface WaitForEvalRunOptions {
  /** Wait between reads, in milliseconds. Default 5 000. */
  intervalMs?: number;
  /** Give up after this long, in milliseconds, with `EvalRunTimeoutError`. Default 1 800 000 (30 minutes). */
  timeoutMs?: number;
  /** Stops waiting with `PlaticAbortError`. */
  signal?: AbortSignal;
  /** Retries of each read. */
  maxRetries?: number;
}

export type EvalRunSummary = ListEvalRunsData[number];

/** A profile of the platform: which kind of agent a scenario tests. A scenario without `profileId` uses `general`. */
export type EvalProfile = ListEvalProfilesData[number];

/**
 * Shown before running. `assistance_disabled`: that version has assistance off and those scenarios require help
 * (run anyway, their `assistance_requested` check fails with a message saying the tested version has assistance off).
 * `too_many_trials`: more trials than one run allows.
 */
export type EvalEstimateWarning = EvalRunEstimate["warnings"][number];

/** `passed`, `failed` or `inconclusive` (only errored trials, or nothing valid). Null on a run until it finishes. */
export type EvalRunOutcome = NonNullable<EvalRunSummary["outcome"]>;

/** One trial of a launch, as `runs.get` lists it. */
export type EvalTrialSummary = EvalLaunchDetail["trials"][number];

/** Why a trial ended. Null on a trial while it is queued or running. */
export type EvalTrialEndReason = NonNullable<EvalTrialDetail["endReason"]>;

/** One step of a trial's conversation; `seq` alone orders them. */
export type EvalTrialEvent = EvalTrialDetail["events"][number];

/**
 * What one check found in a trial; `eventIds` points at the conversation events it is about. `check` names it:
 * `<kind>:<what>` for a check of `expect.checks` (`tool_called:save_contact`, `tool_called_before:a>b`,
 * `message_contains:agent:<text>`, `assistance_requested:false`), `outcome` or `process` for the judge's criteria.
 * `severity` is `must` (a failure fails the trial) or `should` (reported, does not fail it).
 */
export type EvalVerdict = EvalTrialDetail["verdicts"][number];

/**
 * The agent asked a person for help (`source`: the agent, a guardrail or a subagent). `waitingMessage` is what the
 * customer received; the trial ends there with `endReason: "assistance_requested"`. Nobody is notified in a test.
 */
export type EvalAssistanceRequestEvent = Extract<EvalTrialEvent, { type: "assistance_request" }>;

/** A comparison warning: `missing_run`, `suite_changed`, `knowledge_changed` or `errored_trials`. */
export type EvalCompareWarning = EvalCompareResult["warnings"][number];

type CheckSeverity = { severity?: "must" | "should" };

/**
 * A check of a scenario's `expect.checks`, for writing scenario content with types. The API validates it; `setup`
 * and the `state_equals` check are no longer accepted (the agent runs its real tools).
 */
export type EvalCheck = CheckSeverity &
  (
    | { kind: "tool_called"; tool: string; argsInclude?: Record<string, unknown> }
    | { kind: "tool_not_called"; tool: string }
    | { kind: "tool_called_before"; first: string; then: string }
    | { kind: "tool_call_sequence"; calls: Array<{ tool: string; argsInclude?: Record<string, unknown> }> }
    | { kind: "message_contains"; text: string; role?: "user" | "agent"; caseSensitive?: boolean }
    /** `expected: true` passes only when the agent asks a person for help; false, only when it does not. */
    | { kind: "assistance_requested"; expected: boolean }
  );

/**
 * Scenario content (`scenario` of `evals.scenarios.create` and `addVersion`), for writing it with types. The API
 * validates it. Without `profileId` the API uses `general`; without `run.nTrials` the engine runs 4 trials (the
 * platform and the agent creator create scenarios with 3).
 */
export type EvalScenarioContent = {
  scenarioId: string;
  title: string;
  profileId?: string;
  type: "script" | "persona";
  /** `script`: the exact customer lines (`steps`). `persona`: `goal`, `persona`, `facts` and `behaviors`. */
  user: { steps?: string[]; goal?: string; persona?: string; facts?: Record<string, unknown>; behaviors?: string[] };
  /** At least one of `checks`, `outcome` (graded by a judge) or `process` (graded from the ordered trace). */
  expect: { checks?: EvalCheck[]; outcome?: string; process?: string };
  run?: { nTrials?: number; maxTurns?: number };
};

/** A new scenario. Without `profileId` it tests the `general` profile. */
export interface CreateEvalScenarioParams {
  scenario: EvalScenarioContent;
}

/**
 * A new version of a scenario: the whole content again, `profileId` included (the API does not carry it over).
 * Start from the content you read: `{ scenario: { ...current.scenario, title: "…" } }`.
 */
export interface AddEvalScenarioVersionParams {
  scenario: EvalScenarioContent & { profileId: string };
}

/** One version of a scenario, as the API answers it: the content comes back complete, with its defaults filled. */
export type EvalScenario = Omit<EvalScenarioResource, "scenario"> & {
  scenario: EvalScenarioContent & { profileId: string; targetKind?: "legacy_agent" };
};

/** The platform's profiles, the workspace and platform scenario catalog, and the workspace's reusable suites. */
export class Evals {
  readonly profiles: EvalProfiles;
  readonly scenarios: EvalScenarios;
  readonly suites: EvalSuites;

  constructor(transport: Transport) {
    this.profiles = new EvalProfiles(transport);
    this.scenarios = new EvalScenarios(transport);
    this.suites = new EvalSuites(transport);
  }
}

export class EvalProfiles {
  constructor(private readonly transport: Transport) {}

  /** Every profile of the platform (`profileId`, `version`, `title`). One list, without pagination. */
  async list(options: CallOptions = {}): Promise<EvalProfile[]> {
    return this.transport.data("listEvalProfiles", {}, options);
  }
}

export class EvalScenarios {
  constructor(private readonly transport: Transport) {}

  /** The latest version of every scenario the workspace sees (its own and the platform's). One list, without pagination. */
  async list(options: CallOptions = {}): Promise<EvalScenario[]> {
    return (await this.transport.data("listEvalScenarios", {}, options)) as EvalScenario[];
  }

  /**
   * Creates an active workspace scenario; its content has no workspace, agent or author ids. The agent runs its
   * real tools; a scenario that requires help uses `assistance_requested`.
   *
   * ```ts
   * const scenario = await platic.evals.scenarios.create({
   *   scenario: {
   *     scenarioId: "opening-hours",
   *     title: "Asks for the opening hours",
   *     type: "script",
   *     user: { steps: ["Hi, what time do you open tomorrow?"] },
   *     expect: { checks: [{ kind: "assistance_requested", expected: false }], outcome: "Gives tomorrow's opening hours" },
   *   },
   * });
   * ```
   */
  async create(body: CreateEvalScenarioParams, options: CallOptions = {}): Promise<EvalScenario> {
    return (await this.transport.data("createEvalScenario", { body }, options)) as EvalScenario;
  }

  /** Adds a version with the whole content (see `AddEvalScenarioVersionParams`). Editing a platform scenario creates a workspace copy. */
  async addVersion(scenarioId: string, body: AddEvalScenarioVersionParams, options: CallOptions = {}): Promise<EvalScenario> {
    return (await this.transport.data("addEvalScenarioVersion", { params: { scenarioId }, body }, options)) as EvalScenario;
  }

  /**
   * Archives a workspace scenario: every version becomes `archived` and no new run uses it; archiving again returns
   * it as it is. `ConflictError` with `EVAL_SCENARIO_IN_USE` (its `suiteIds`) while a suite that is not archived lists
   * it, or `EVAL_SCENARIO_READONLY` for a platform scenario.
   */
  async archive(scenarioId: string, options: CallOptions = {}): Promise<EvalScenario> {
    return (await this.transport.data("archiveEvalScenario", { params: { scenarioId } }, options)) as EvalScenario;
  }
}

export class EvalSuites {
  constructor(private readonly transport: Transport) {}

  /** All workspace suites, including archived ones. One list, without pagination. */
  async list(options: CallOptions = {}): Promise<EvalSuiteResource[]> {
    return this.transport.data("listEvalSuites", {}, options);
  }

  /** With `agentId` the suite holds that agent's tests: changing or archiving it needs edit access to that agent. */
  async create(body: CreateEvalSuiteRequest, options: CallOptions = {}): Promise<EvalSuiteResource> {
    return this.transport.data("createEvalSuite", { body }, options);
  }

  /**
   * Replaces the suite: name, members and `archived`. Without `description` the suite keeps its own. `agentId`: left
   * out keeps the agent, null unlinks it, another id moves the suite (edit access to both agents).
   */
  async update(suiteId: string, body: UpdateEvalSuiteRequest, options: CallOptions = {}): Promise<EvalSuiteResource> {
    return this.transport.data("updateEvalSuite", { params: { suiteId }, body }, options);
  }
}

/** Runs, comparison and optional on-publish settings of an agent. Calls never publish an agent. */
export class AgentEvals {
  readonly runs: EvalRuns;
  readonly onPublish: EvalOnPublish;

  constructor(private readonly transport: Transport) {
    this.runs = new EvalRuns(transport);
    this.onPublish = new EvalOnPublish(transport);
  }

  /**
   * Compares existing finished runs, including warnings about incomparable snapshots. Starts nothing. Each
   * `scenarios[].results[i]` is the result of `versions[i]` (null when that version has no run of the scenario).
   */
  async compare(agentId: string, params: CompareEvalParams, options: CallOptions = {}): Promise<EvalCompareResult> {
    return this.transport.data("compareEvalRuns", { params: { agentId }, query: { suiteId: params.suiteId, versions: params.versions.join(",") } }, options);
  }
}

export class EvalRuns {
  constructor(private readonly transport: Transport) {}

  /** One page of runs, newest first. */
  async list(agentId: string, params: ListEvalRunsParams = {}, options: CallOptions = {}): Promise<Page<EvalRunSummary>> {
    const query = { versionId: params.versionId, suiteId: params.suiteId, limit: params.limit, pageToken: params.pageToken };
    return this.transport.page("listEvalRuns", { params: { agentId }, query }, options);
  }

  /** Lazy pagination of existing runs. Does not launch or poll an evaluation. */
  iterate(agentId: string, params: Omit<ListEvalRunsParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<EvalRunSummary, void, undefined> {
    return paginate((pageToken) => this.list(agentId, { ...params, pageToken }, options));
  }

  /**
   * Estimates a launch without writing or running it: trials, the most internal messages it can charge (each agent
   * turn is one) and `warnings` to show before running. A read: a `platic:read` token may call it.
   */
  async estimate(agentId: string, params: EvalRunParams, options: CallOptions = {}): Promise<EvalRunEstimate> {
    const body = runBody(params);
    return this.transport.data("estimateEvalRun", { params: { agentId }, body }, options);
  }

  /**
   * Explicitly starts a launch. HTTP 202 means accepted, not completed; runs may still be empty.
   * Every agent turn uses internal messages: estimate first. A retry after a lost answer never starts a second
   * launch. The SDK never launches another run on its own; `wait` reads the launch until it ends.
   */
  async start(agentId: string, params: EvalRunParams, options: CallOptions = {}): Promise<EvalLaunchResource> {
    const body = runBody(params);
    return this.transport.data("startEvalRun", { params: { agentId }, body }, options);
  }

  /**
   * Fetches one launch and its trials without waiting for completion. Each run has `outcome` and `erroredTrials`
   * (trials in `error` or `cancelled` are infrastructure failures and never count against the agent); each trial
   * has `endReason` and `assistanceAvailable`.
   */
  async get(agentId: string, launchId: string, options: CallOptions = {}): Promise<EvalLaunchDetail> {
    return this.transport.data("getEvalRun", { params: { agentId, launchId } }, options);
  }

  /**
   * Reads the launch every `intervalMs` until it is `completed` or `cancelled` and returns it, with each run's
   * `outcome` and every trial's verdicts. It only reads: it never starts, retries or cancels a launch. After
   * `timeoutMs`, `EvalRunTimeoutError` with the last state; the launch keeps running.
   *
   * ```ts
   * const launch = await platic.agents.evals.runs.start(agentId, { suiteId, versions: ["draft", "published"] });
   * const done = await platic.agents.evals.runs.wait(agentId, launch.launchId);
   * for (const run of done.runs) console.log(run.versionId, run.outcome);
   * ```
   */
  async wait(agentId: string, launchId: string, options: WaitForEvalRunOptions = {}): Promise<EvalLaunchDetail> {
    const intervalMs = positive("intervalMs", options.intervalMs ?? 5_000);
    const timeoutMs = positive("timeoutMs", options.timeoutMs ?? 1_800_000);
    const call: CallOptions = { signal: options.signal, maxRetries: options.maxRetries };
    const path = `/v1/agents/${encodeURIComponent(agentId)}/evals/runs/${encodeURIComponent(launchId)}`;
    const started = Date.now();
    for (let reads = 1; ; reads += 1) {
      const launch = await this.get(agentId, launchId, call);
      if (launch.status === "completed" || launch.status === "cancelled") return launch;
      const waitedMs = Date.now() - started;
      if (waitedMs >= timeoutMs) {
        throw new EvalRunTimeoutError(`Launch ${launchId} of agent ${agentId} is still ${launch.status} after ${waitedMs} ms`, agentId, launchId, launch, waitedMs);
      }
      const info: RequestInfo = { operation: "getEvalRun", method: "GET", path, attempts: reads };
      await this.transport.wait(Math.min(intervalMs, timeoutMs - waitedMs), options.signal, info);
    }
  }

  /** Conversation events of one trial, ordered by seq, each with its `eventId`; includes `assistance_request` events. */
  async trial(agentId: string, launchId: string, runId: string, trialId: string, options: CallOptions = {}): Promise<EvalTrialDetail> {
    return this.transport.data("getEvalTrial", { params: { agentId, launchId, runId, trialId } }, options);
  }

  /** HTTP 202 requests cancellation: trials already running finish their turn. It does not wait. */
  async cancel(agentId: string, launchId: string, options: CallOptions = {}): Promise<EvalCancelResult> {
    return this.transport.data("cancelEvalRun", { params: { agentId, launchId } }, options);
  }
}

export class EvalOnPublish {
  constructor(private readonly transport: Transport) {}

  /** Needs only read access to the agent. */
  async get(agentId: string, options: CallOptions = {}): Promise<EvalOnPublishResource> {
    return this.transport.data("getEvalOnPublish", { params: { agentId } }, options);
  }

  /**
   * Sets which suites the server runs after a future confirmed publication. An empty list disables it.
   * Live setting outside agent versions. This call does not publish or start a run.
   */
  async set(agentId: string, body: SetEvalOnPublishRequest, options: CallOptions = {}): Promise<EvalOnPublishResource> {
    return this.transport.data("setEvalOnPublish", { params: { agentId }, body }, options);
  }
}

/** The body of `estimate` and `start`: the suite or the scenario, never both, and a copy of the versions. */
function runBody(params: EvalRunParams): StartEvalRunRequest {
  const versions = [...params.versions];
  if (params.suiteId !== undefined && params.scenarioId !== undefined) {
    throw new PlaticUsageError("Pass suiteId or scenarioId, not both");
  }
  if (params.scenarioId !== undefined) return { scenarioId: params.scenarioId, versions };
  if (params.suiteId !== undefined) return { suiteId: params.suiteId, versions };
  throw new PlaticUsageError("Pass suiteId (a suite) or scenarioId (one scenario)");
}
