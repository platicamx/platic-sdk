/*
 * Custom functions (`/v1/tools/functions`): TypeScript the workspace writes that Platica verifies, deploys to an isolated
 * runtime and gives to agents as a tool called `fn_<name>`. The generator does not take its OpenAPI document yet: these
 * types are written by hand from the API's contract, like the database connections. A secret's value never goes in nor comes out: secrets of
 * `/v1/secrets` are bound to the function's slots.
 */

/** The states of a function. */
export const FUNCTION_STATUSES = ["draft", "enabled", "paused"] as const;

/** `draft`: never published. `enabled`: published and visible to agents. `paused`: kept, but no agent sees it. */
export type FunctionStatus = (typeof FUNCTION_STATUSES)[number];

/** The packages a function may import. `tools.functions.runtime` gives the live list, each with a description (no version number). */
export const FUNCTION_PACKAGES = ["zod", "@platica/functions", "fast-xml-parser", "date-fns", "decimal.js", "papaparse", "lodash-es"] as const;

/**
 * The limits of custom functions, as the API answers them in `tools.functions.usage`, `list` and
 * `runtime`. Sizes are in bytes, in decimal units (256 KB is 256 000).
 */
export interface FunctionLimits {
  functionsPerWorkspace: number;
  callsPerMinutePerFunction: number;
  callsPerDayPerWorkspace: number;
  callsPerMonthPerWorkspace: number;
  /** Publishing and testing each deploy. */
  deploysPerDayPerWorkspace: number;
  timeoutSeconds: { min: number; max: number; default: number };
  memoryMb: number;
  inputBytes: number;
  outputBytes: number;
  sourceBytes: number;
  httpCallsPerRun: number;
  httpTimeoutSeconds: number;
  httpResponseBytes: number;
  allowedDomains: number;
  secretSlots: number;
}

/** A problem the verification found. */
export interface FunctionVerifyIssue {
  /** The stage that found it: `size`, `parse`, `typecheck`, `imports`, `deny`, `bundle`, `schema` or `domains`. */
  stage: string;
  code: string;
  /** For people (Spanish). */
  message: string;
  line?: number;
  column?: number;
  severity?: "error" | "warning";
}

/** The last verification. `get` answers all of it; `list` answers a summary that may carry only `ok`. */
export interface FunctionLastVerify {
  ok: boolean;
  /** ISO 8601. */
  at?: string;
  issues?: FunctionVerifyIssue[];
}

/** A credential the code uses: it reads `secrets.<slot>`, a placeholder the gateway fills only for calls to `origin`. */
export interface FunctionSecretSlotDeclaration {
  /** Uppercase letters, digits and underscores, such as `API_KEY`. */
  slot: string;
  /** `https://` origin whose host is in `allowedDomains`: the only destination the secret is sent to. */
  origin: string;
}

/** A declared slot and whether a secret is bound to it. Never a value, nor the id of the secret: the API does not know it. */
export interface FunctionSecretSlot {
  slot: string;
  origin: string | null;
  state: "bound" | "missing";
}

/** A custom function. Every method of `tools.functions` that changes one answers it. */
export interface CustomFunction {
  id: string;
  /** Lowercase letters, digits and underscores, 3 to 41, unique in the workspace. Cannot change. */
  name: string;
  displayName?: string;
  /** What it does and when to use it, for the agent's model. */
  description?: string;
  status: FunctionStatus;
  /** The current draft (TypeScript). The list may leave it out. */
  source?: string;
  draftChecksum?: string | null;
  allowedDomains?: string[];
  timeoutSeconds?: number;
  secretSlots?: FunctionSecretSlotDeclaration[];
  /** JSON Schema the agent sees, from the last successful verification. */
  inputSchema?: Record<string, unknown> | null;
  /** The version agents run; `null` before the first publication. */
  liveVersion?: number | null;
  /** Whether the draft differs from the live version. */
  hasUnpublishedChanges?: boolean;
  /** `null` when it was never verified. */
  lastVerify?: FunctionLastVerify | null;
  createdAt?: string;
  /** `api:<keyId>` or `user:<uid>`. */
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
  /** `fn_<name>`: the tool name agents see. */
  toolName?: string;
  /** While enabled, the id `agents.tools.connect` takes (the function's id). */
  toolId: string | null;
  secrets: FunctionSecretSlot[];
  /** What follows, in words. */
  nextStep: string;
}

/** What `tools.functions.list` returns: the API's `data` as `items`, and the `limits` and `usage` that come next to it. */
export interface FunctionList {
  items: CustomFunction[];
  limits: FunctionLimits | null;
  usage: FunctionUsageCounts | null;
}

export interface CreateFunctionParams {
  /** Lowercase letters, digits and underscores, 3 to 41, starting with a letter. The agent sees `fn_<name>`. */
  name: string;
  /** 10 to 1 000 characters: what it does and when to use it. It decides whether the agent calls it. */
  description: string;
  /** Up to 80 characters. */
  displayName?: string;
  /** TypeScript, up to 100 KB. Without it, the template. */
  source?: string;
  /** Exact hosts in lowercase, HTTPS only, such as `api.example.com` (punycode for non-ASCII names; no IP addresses); up to 10. */
  allowedDomains?: string[];
  /** 1 to 60, default 20. */
  timeoutSeconds?: number;
  /** Up to 10. Bind a secret to each with `bindSecret`. */
  secretSlots?: FunctionSecretSlotDeclaration[];
}

/**
 * The fields of the draft to change. Lists are replaced whole; changing `allowedDomains` or `secretSlots` asks for the
 * secrets to be bound again. The live version stays until the next `publish`.
 */
export type UpdateFunctionParams = Partial<Omit<CreateFunctionParams, "name">>;

export interface VerifyFunctionParams {
  /** Code to check instead of the saved draft; it is not saved. */
  source?: string;
}

/** What `tools.functions.verify` answers. A failed verification is an answer, not an error. */
export interface FunctionVerifyResult {
  ok: boolean;
  issues: FunctionVerifyIssue[];
  /** JSON Schema the agent will see, when the verification passed and the service sends it. */
  inputSchema?: Record<string, unknown>;
  checksum?: string;
  nextStep?: string;
}

export interface TestFunctionParams {
  /** A JSON object that fits the function's `input` schema; up to 256 KB. */
  input?: Record<string, unknown>;
  /** Code to test instead of the saved draft. */
  source?: string;
}

export interface RunFunctionParams {
  /** A JSON object that fits the function's `input` schema; up to 256 KB. */
  input?: Record<string, unknown>;
}

/** The codes of a run that failed inside the function: `error.code` of a `FunctionRunResult` with `ok: false`. */
export type FunctionRunErrorCode = "FUNCTION_ERROR" | "TIMEOUT" | "INPUT_INVALID" | "OUTPUT_TOO_LARGE" | "EGRESS_DENIED" | "SECRET_MISSING" | "BUSY" | "NOT_DEPLOYED";

/** The codes of a run that failed inside the function, and `details.code` of the API's errors about functions. */
export type FunctionErrorCode =
  | FunctionRunErrorCode
  | "NOT_FOUND"
  | "NAME_TAKEN"
  | "VALIDATION_FAILED"
  | "NOT_PUBLISHED"
  | "PAUSED"
  | "LIMIT_REACHED"
  | "VERIFY_TIMEOUT"
  | "SECRET_ORIGIN_MISMATCH"
  | "VERIFY_BUSY"
  | "DEPLOY_IN_PROGRESS"
  | "SECRETS_TOO_LARGE"
  | "PROVIDER_UNAVAILABLE"
  | "SECRET_AUTHORIZATION_REQUIRED"
  | "CONFLICT"
  | "REQUEST_TOO_LARGE"
  | "SERVICE_UNAVAILABLE"
  | "SERVICE_NOT_CONFIGURED"
  | "OPERATION_UNCONFIRMED";

/**
 * `details.limit` of a `LIMIT_REACHED`: `functions_per_workspace` is a 409; the others are a 429 with
 * `details.resetAt`. The service may add more.
 */
export type FunctionLimitName = "functions_per_workspace" | "per_minute" | "per_day" | "per_month" | "deploys_per_day" | "verifies_per_minute" | "concurrent_runs" | (string & {});

export interface FunctionHttpCall {
  method: string;
  host: string;
  /** `null` when the call got no answer (a timeout, a refused connection); `error` says why. */
  status?: number | null;
  error?: string;
  durationMs?: number;
}

/**
 * What `test` and `run` answer. A run that fails inside the code is an answer with `ok: false` and `error`, not an
 * exception. Secret values never travel through the API: Platica resolves the secrets bound to the function when it
 * tests or runs it. `SECRET_MISSING` means the code read a slot with no secret bound: bind it with `bindSecret`.
 */
export interface FunctionRunResult {
  ok: boolean;
  /** What `run` returned, when `ok`. */
  output?: unknown;
  error?: { code: FunctionErrorCode | (string & {}); message: string };
  durationMs: number;
  logs: string[];
  httpCalls: FunctionHttpCall[];
  runId: string;
  version: number | "draft";
  nextStep?: string;
}

export interface PublishFunctionParams {
  /** What changed, up to 500 characters. */
  notes?: string;
}

/** What `publish` answers. */
export interface FunctionPublication {
  version: number;
  function: CustomFunction;
  /** The id `agents.tools.connect` takes. */
  toolId: string | null;
}

/** A published version: it never changes. */
export interface FunctionVersion {
  version: number;
  checksum?: string;
  inputSchema?: Record<string, unknown>;
  allowedDomains?: string[];
  timeoutSeconds?: number;
  secretSlots?: FunctionSecretSlotDeclaration[];
  /** ISO 8601. */
  publishedAt: string;
  publishedBy?: string;
  notes?: string;
  /** Only when reading one version. */
  source?: string;
}

/** One run. Never a secret: the gateway redacts their values. */
export interface FunctionRun {
  id?: string;
  functionId: string;
  functionName?: string;
  version?: number | "draft";
  trigger: "agent" | "manual" | "test";
  ok: boolean;
  errorCode?: string;
  errorMessage?: string;
  durationMs?: number;
  /** Up to 4 KB. */
  inputPreview?: string;
  /** Up to 4 KB. */
  outputPreview?: string;
  logs?: string[];
  httpCalls?: FunctionHttpCall[];
  agentId?: string;
  conversationId?: string;
  /** Who asked for it, as a kind, without ids; `null` when it is not known. */
  actor?: "user" | "api_key" | "agent" | null;
  /** ISO 8601. */
  at: string;
}

export interface ListFunctionRunsParams {
  /** One function's runs; without it, every function's. */
  functionId?: string;
  /** 1 to 100, default 50. */
  limit?: number;
  /** The `nextPageToken` of the previous page, as it came. */
  pageToken?: string;
  /** @deprecated The earlier name of `pageToken`. */
  cursor?: string;
}

/** A page of runs, newest first. */
export interface FunctionRunPage {
  data: FunctionRun[];
  /** Send it as `pageToken` for the next page; `null` on the last one. */
  nextPageToken: string | null;
}

export interface FunctionUsageCounts {
  today?: number;
  month?: number;
  functions?: number;
  deploysToday?: number;
}

export interface FunctionUsage {
  limits: FunctionLimits;
  usage: FunctionUsageCounts;
}

export interface FunctionRuntime {
  /** `typescript`. */
  language?: string;
  /** Such as `nodejs22.x`. */
  runtime?: string;
  /** What the code may import. No version numbers: Platica keeps them current. */
  packages: { name: string; description: string }[];
  limits: FunctionLimits;
  /** The code a function starts with. */
  template: string;
  /** The TypeScript types of `@platica/functions`. */
  typesDts: string;
}

export interface BindFunctionSecretParams {
  /** A declared slot, such as `API_KEY`. */
  slot: string;
  /** From `secrets.list`. */
  secretId: string;
}

/**
 * What `bindSecret` and `unbindSecret` answer when it was done but the function could not be read back: only that slot,
 * `bound` or `missing`. Do not repeat it; read the function with `get`.
 */
export interface FunctionSecretBinding {
  id: string;
  partial: true;
  secrets: FunctionSecretSlot[];
  nextStep: string;
}

export interface FunctionDeletion {
  id: string;
  deleted: true;
}
