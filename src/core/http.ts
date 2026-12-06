import { SDK_VERSION } from "../version.js";
import { apiError, PlaticAbortError, PlaticApiError, PlaticConnectionError, PlaticTimeoutError, PlaticUsageError, type RequestInfo } from "./errors.js";
import { BARE, operations, policyOf, secretValuesOf, type OperationId, type OperationTypes } from "./operations.js";
import type { OperationSpec } from "../generated/operations.js";
import type { Page } from "./pagination.js";
import { redactCause, redactDeep, secretList } from "./redact.js";

export const DEFAULT_BASE_URL = "https://api.platic.ai";

export interface ClientOptions {
  /**
   * `pl_key_…` API key or `pl_at_…` OAuth access token. Sent as `Authorization: Bearer` to `baseUrl` only: it is
   * never put in an error, never sent over plain `http://` to a host other than this machine, and never follows a
   * redirect.
   */
  apiKey: string;
  /**
   * Root of the API, without `/v1`. Default `https://api.platic.ai`. It must be `https://`; plain `http://` is
   * accepted only for `localhost`, `127.0.0.1` and `[::1]` (a local server or proxy).
   */
  baseUrl?: string;
  /**
   * Only for a credential with several workspaces (OAuth): the workspace every call acts on. A change lands there and
   * a read answers for it alone; a workspace the credential does not cover is refused (`InvalidRequestError`).
   */
  workspace?: string;
  /**
   * Time limit of each attempt, in milliseconds. Default 30 000; calls that wait on an outside server wait at least
   * 120 000, and `chat.send` at least 550 000.
   */
  timeoutMs?: number;
  /** Retries after the first attempt for network failures, timeouts, 408, 429, 500, 502, 503 and 504. Default 2. */
  maxRetries?: number;
  /** First wait between attempts, doubled each time, with jitter. Default 500. */
  retryDelayMs?: number;
  /** Longest wait between attempts. A `Retry-After` longer than this is not waited: the error is thrown. Default 8 000. */
  maxRetryDelayMs?: number;
  /** `fetch` to use. Default the global one. */
  fetch?: typeof fetch;
  /**
   * The client refuses to start in a browser, where anyone who opens the page could read the API key. Set this only
   * when you understand that risk, for example in a test environment that defines `window` and `document`, or an
   * internal tool whose users already hold the key.
   */
  dangerouslyAllowBrowser?: boolean;
}

/** Options of any call. */
export interface CallOptions {
  /** Stops the call. An aborted call is not retried and throws `PlaticAbortError`. */
  signal?: AbortSignal;
  /** Overrides `timeoutMs` of the client for this call. */
  timeoutMs?: number;
  /** Overrides `maxRetries` of the client for this call. */
  maxRetries?: number;
}

/** What a call sends besides its options. */
export interface CallArgs<Op extends OperationId = OperationId> {
  params?: Record<string, string>;
  query?: Record<string, string | number | boolean | undefined>;
  body?: OperationTypes[Op]["body"];
  /** The retry key of a logical call that sends the same change more than once (an upload session reopened). */
  key?: string;
  /** Sent as `If-Resource-Version`, only to the operations that take it. */
  expectedVersion?: string;
}

/** A 2xx answer: `data` of the envelope (or the whole body of an answer without one; null for 204). */
export interface CallResult<Op extends OperationId = OperationId> {
  data: OperationTypes[Op]["data"];
  nextPageToken: string | null;
  /** The whole parsed body. */
  body: unknown;
  status: number;
  attempts: number;
}

/** A 2xx answer read as text (`Transport.text`). */
export interface TextResult {
  text: string;
  headers: Headers;
  status: number;
  attempts: number;
}

/** How one PUT to an upload session ended. */
export type PutResult = { ok: true; status: number } | { ok: false; status: number | null; retryable: boolean; timedOut: boolean; cause?: unknown };

const RETRY_STATUSES: ReadonlySet<number> = new Set([408, 429, 500, 502, 503, 504]);
const KEY_PREFIX = "platic-sdk";
/** Hosts that plain `http://` may reach: this machine only. */
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** What an HTTP header can carry of a token: visible ASCII, no spaces. */
const TOKEN = /^[\x21-\x7e]+$/;
/** A resource version, as `meta.resourceVersion` returns it. */
const RESOURCE_VERSION = /^[A-Za-z0-9_-]{1,64}$/;

class AttemptTimeout extends Error {}

/** Sends the operations: URL, headers, envelope, errors, timeouts and bounded retries. */
export class Transport {
  /** A true private field: not shown by `console.log`/`util.inspect`, not serialized by `JSON.stringify`. */
  readonly #apiKey: string;
  private readonly baseUrl: string;
  private readonly workspace: string | undefined;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly maxRetryDelayMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ClientOptions) {
    if (!options || typeof options.apiKey !== "string" || options.apiKey.trim() === "") {
      throw new PlaticUsageError("apiKey is required: a pl_key_… API key or a pl_at_… OAuth access token");
    }
    const apiKey = options.apiKey.trim();
    // Checked here because fetch would refuse the header with an error that quotes its value.
    if (!TOKEN.test(apiKey)) throw new PlaticUsageError("apiKey has characters an HTTP header cannot carry (spaces, line breaks or non-ASCII): copy the key again");
    if (!options.dangerouslyAllowBrowser && isBrowser()) {
      throw new PlaticUsageError(
        "Platic refuses to run in a browser, where anyone who opens the page could read the API key. Call the API from your server; " +
          "pass dangerouslyAllowBrowser: true only if you understand that risk.",
      );
    }
    this.#apiKey = apiKey;
    const baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
    let parsed: URL;
    try {
      parsed = new URL(baseUrl);
    } catch {
      // The value is not repeated: a misplaced variable could put a credential here.
      throw new PlaticUsageError("baseUrl is not a URL: pass the root of the API, such as https://api.platic.ai");
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new PlaticUsageError("baseUrl must be https://");
    if (parsed.protocol === "http:" && !LOOPBACK_HOSTS.has(parsed.hostname)) {
      throw new PlaticUsageError("baseUrl must be https://: plain http:// would send the API key unencrypted. It is accepted only for localhost, 127.0.0.1 and [::1].");
    }
    if (parsed.username || parsed.password) throw new PlaticUsageError("baseUrl must not carry a user name or password");
    if (parsed.search || parsed.hash) throw new PlaticUsageError("baseUrl must not carry a query or a fragment");
    this.baseUrl = parsed.toString().replace(/\/+$/, "");
    if (options.workspace !== undefined && typeof options.workspace !== "string") throw new PlaticUsageError("workspace must be a workspace id");
    this.workspace = options.workspace || undefined;
    this.timeoutMs = positive("timeoutMs", options.timeoutMs ?? 30_000);
    this.maxRetries = retries(options.maxRetries ?? 2);
    this.retryDelayMs = nonNegative("retryDelayMs", options.retryDelayMs ?? 500);
    this.maxRetryDelayMs = nonNegative("maxRetryDelayMs", options.maxRetryDelayMs ?? 8_000);
    const fetchImpl = options.fetch ?? globalThis.fetch;
    if (typeof fetchImpl !== "function") throw new PlaticUsageError("No fetch available: pass options.fetch");
    this.fetchImpl = fetchImpl;
  }

  /** The client's `workspace` option, which every call also sends as `?workspace=`. */
  get defaultWorkspace(): string | undefined {
    return this.workspace;
  }

  /** `data` of the answer. */
  async data<Op extends OperationId>(operationId: Op, args: CallArgs<Op> = {}, options: CallOptions = {}): Promise<OperationTypes[Op]["data"]> {
    return (await this.call(operationId, args, options)).data;
  }

  /** One page: `data` and `nextPageToken`. */
  async page<Op extends OperationId>(operationId: Op, args: CallArgs<Op> = {}, options: CallOptions = {}): Promise<Page<ItemOf<OperationTypes[Op]["data"]>>> {
    const answer = await this.call(operationId, args, options);
    if (!Array.isArray(answer.data)) throw this.unexpected(operationId, answer.status, answer.attempts, "the page has no list");
    return { data: answer.data as ItemOf<OperationTypes[Op]["data"]>[], nextPageToken: answer.nextPageToken };
  }

  async call<Op extends OperationId>(operationId: Op, args: CallArgs<Op> = {}, options: CallOptions = {}): Promise<CallResult<Op>> {
    const { status, text, headers, info } = await this.exchange(operationId, args, options, "application/json");
    const attempts = info.attempts;
    if (status === 204) return { data: null as OperationTypes[Op]["data"], nextPageToken: null, body: null, status, attempts };
    const parsed = parseJson(text);
    if (isEnvelope(parsed)) {
      const nextPageToken = typeof parsed.nextPageToken === "string" ? parsed.nextPageToken : null;
      return { data: parsed.data as OperationTypes[Op]["data"], nextPageToken, body: parsed, status, attempts };
    }
    if (BARE.has(operationId) && typeof parsed === "object" && parsed !== null) {
      return { data: parsed as OperationTypes[Op]["data"], nextPageToken: null, body: parsed, status, attempts };
    }
    throw new PlaticApiError(status, { code: "UNEXPECTED_RESPONSE", message: `${operationId}: the answer is not the API envelope`, details: {} }, { ...info }, headers);
  }

  /**
   * A 2xx answer read as text, for the operations that answer a file (`format=csv`): the body as it came and the
   * response headers. Errors, retries and timeouts are the same as `call`.
   */
  async text<Op extends OperationId>(operationId: Op, args: CallArgs<Op>, accept: string, options: CallOptions = {}): Promise<TextResult> {
    const { status, text, headers, info } = await this.exchange(operationId, args, options, accept);
    return { text, headers, status, attempts: info.attempts };
  }

  /** Sends the operation until it gets a 2xx answer, which it returns unread; anything else throws. */
  private async exchange<Op extends OperationId>(
    operationId: Op,
    args: CallArgs<Op>,
    options: CallOptions,
    accept: string,
  ): Promise<{ status: number; text: string; headers: Headers; info: RequestInfo }> {
    const spec: OperationSpec = operations[operationId];
    if (!spec) throw new PlaticUsageError(`Unknown operation ${String(operationId)}`);
    const policy = policyOf(operationId);

    // Everything that can be wrong with the call is refused here, before anything is sent.
    let path: string = spec.path;
    for (const name of spec.pathParams) {
      const value = args.params?.[name];
      if (typeof value !== "string" || value === "") throw new PlaticUsageError(`${operationId}: ${name} is required`);
      // Each id is one path segment: `/`, `?` and `#` are encoded, and `.` or `..`, which a URL resolves to another
      // path (`/v1/agents/a1/tools/..` is `/v1/agents/a1`), are refused.
      if (value === "." || value === "..") throw new PlaticUsageError(`${operationId}: ${name} cannot be "${value}"`);
      path = path.replace(`{${name}}`, encodeURIComponent(value));
    }
    const url = new URL(this.baseUrl + path);
    for (const { name, required } of spec.query) {
      const value = args.query?.[name];
      if (value === undefined || value === "") {
        if (required) throw new PlaticUsageError(`${operationId}: ${name} is required`);
        continue;
      }
      url.searchParams.set(name, String(value));
    }
    if (this.workspace) url.searchParams.set("workspace", this.workspace);

    const headers: Record<string, string> = {
      authorization: `Bearer ${this.#apiKey}`,
      accept,
      "user-agent": `platic-sdk/${SDK_VERSION}`,
    };
    // The same key on every attempt of a change, so a retry after a lost answer is applied once.
    if (policy.retry === "key") headers["idempotency-key"] = args.key ?? this.newKey();
    if (args.expectedVersion !== undefined) {
      if (!spec.headers?.includes("If-Resource-Version")) throw new PlaticUsageError(`${operationId} takes no expectedVersion`);
      if (typeof args.expectedVersion !== "string" || !RESOURCE_VERSION.test(args.expectedVersion)) {
        throw new PlaticUsageError(`${operationId}: expectedVersion must be the meta.resourceVersion of a previous answer`);
      }
      headers["if-resource-version"] = args.expectedVersion;
    }

    let body: string | undefined;
    if (spec.body) {
      if (args.body === undefined && spec.bodyRequired) throw new PlaticUsageError(`${operationId} needs a body`);
      if (args.body !== undefined) {
        try {
          body = JSON.stringify(args.body);
        } catch {
          throw new PlaticUsageError(`${operationId}: the body cannot be sent as JSON (a BigInt, or an object that contains itself)`);
        }
        headers["content-type"] = "application/json";
      }
    } else if (args.body !== undefined) {
      throw new PlaticUsageError(`${operationId} takes no body`);
    }
    // What no error of this call may repeat: the credential and the secret values its body carries.
    const secrets = secretList(this.#apiKey, ...secretValuesOf(operationId, args.body));

    const timeoutMs = positive("timeoutMs", options.timeoutMs ?? Math.max(this.timeoutMs, policy.minTimeoutMs ?? 0));
    const maxRetries = this.retriesOf(options);
    const retryable = policy.retry !== "once";
    const info: RequestInfo = { operation: operationId, method: spec.method, path, attempts: 0 };
    const signal = options.signal;

    for (let attempt = 1; ; attempt += 1) {
      if (signal?.aborted) throw new PlaticAbortError(`${operationId} was aborted`, { ...info }, { cause: signal.reason });
      info.attempts = attempt;
      const timeout = new AbortController();
      const timer = setTimeout(() => timeout.abort(new AttemptTimeout()), timeoutMs);
      const attemptSignal = signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal;
      let status: number;
      let responseHeaders: Headers;
      let text: string;
      let redirected: boolean;
      try {
        // Redirects are not followed, so the credential never reaches another address (see `redirectError`).
        const response = await this.fetchImpl(url, { method: spec.method, headers, body, signal: attemptSignal, redirect: "manual" });
        status = response.status;
        responseHeaders = response.headers;
        redirected = response.type === "opaqueredirect" || (status >= 300 && status < 400);
        text = await response.text();
      } catch (error) {
        if (signal?.aborted) throw new PlaticAbortError(`${operationId} was aborted`, { ...info }, { cause: signal.reason });
        const timedOut = timeout.signal.aborted;
        if (retryable && attempt <= maxRetries) {
          await this.wait(this.backoff(attempt), signal, info);
          continue;
        }
        const message = timedOut
          ? `${operationId}: no answer within ${timeoutMs} ms (${attempt} attempt${attempt > 1 ? "s" : ""})`
          : `${operationId}: the request failed (${attempt} attempt${attempt > 1 ? "s" : ""})`;
        const cause = redactCause(error, secrets);
        throw timedOut ? new PlaticTimeoutError(message, { ...info }, { cause }) : new PlaticConnectionError(message, { ...info }, { cause });
      } finally {
        clearTimeout(timer);
      }

      if (redirected) throw redirectError(operationId, status, responseHeaders, url, { ...info });

      if (status >= 200 && status < 300) return { status, text, headers: responseHeaders, info: { ...info } };

      // An answer that repeats the credential or a secret value sent (a validation message that quotes the input)
      // has it replaced before it becomes the error's message and details.
      const error = apiError(status, redactDeep(parseJson(text), secrets), { ...info }, responseHeaders);
      if (retryable && RETRY_STATUSES.has(status) && attempt <= maxRetries) {
        const delay = this.backoff(attempt, error.retryAfterMs);
        if (delay !== null) {
          await this.wait(delay, signal, info);
          continue;
        }
      }
      throw error;
    }
  }

  /** A retry key for one logical change: `platic-sdk-` and a random UUID. */
  newKey(): string {
    return `${KEY_PREFIX}-${globalThis.crypto.randomUUID()}`;
  }

  /** `maxRetries` of a call: its own, or the client's. */
  retriesOf(options: CallOptions): number {
    return retries(options.maxRetries ?? this.maxRetries);
  }

  /**
   * One `PUT` of a large file's bytes to the upload session a create or replace opened. It carries no API
   * credential (the session URL is the capability) and is never retried here: a new attempt needs a fresh session,
   * which the caller asks for with the same retry key. `timeoutMs` bounds this one attempt.
   */
  async putBytes(url: string, bytes: Uint8Array, contentType: string, timeoutMs: number, signal: AbortSignal | undefined, info: RequestInfo): Promise<PutResult> {
    let target: URL;
    try {
      target = new URL(url);
    } catch {
      return { ok: false, status: null, retryable: false, timedOut: false, cause: new Error("the upload session is not a URL") };
    }
    if (target.protocol !== "https:" && !(target.protocol === "http:" && LOOPBACK_HOSTS.has(target.hostname))) {
      return { ok: false, status: null, retryable: false, timedOut: false, cause: new Error("the upload session is not https") };
    }
    if (signal?.aborted) throw new PlaticAbortError(`${info.operation} was aborted`, { ...info }, { cause: signal.reason });
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(new AttemptTimeout()), positive("uploadTimeoutMs", timeoutMs));
    const attemptSignal = signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal;
    try {
      const response = await this.fetchImpl(target, {
        method: "PUT",
        headers: { "content-type": contentType, "content-length": String(bytes.byteLength) },
        body: bytes as Uint8Array<ArrayBuffer>,
        signal: attemptSignal,
      });
      await response.arrayBuffer().catch(() => undefined);
      if (response.status === 200 || response.status === 201) return { ok: true, status: response.status };
      return { ok: false, status: response.status, retryable: RETRY_STATUSES.has(response.status), timedOut: false };
    } catch (error) {
      if (signal?.aborted) throw new PlaticAbortError(`${info.operation} was aborted`, { ...info }, { cause: signal.reason });
      // The session URL lets anyone who has it upload: kept out of the cause, like the credential.
      return { ok: false, status: null, retryable: true, timedOut: timeout.signal.aborted, cause: redactCause(error, secretList(url, target.href)) };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Wait before attempt `attempt + 1`: exponential with jitter, at least `Retry-After`; null if that is too long. */
  backoff(attempt: number, retryAfterMs: number | null = null): number | null {
    if (retryAfterMs !== null && retryAfterMs > this.maxRetryDelayMs) return null;
    const exponential = Math.min(this.maxRetryDelayMs, this.retryDelayMs * 2 ** (attempt - 1));
    const jittered = exponential * (0.5 + Math.random() / 2);
    return Math.max(retryAfterMs ?? 0, Math.round(jittered));
  }

  /** Waits `ms`, or throws `PlaticAbortError` as soon as `signal` aborts. */
  wait(ms: number | null, signal: AbortSignal | undefined, info: RequestInfo): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new PlaticAbortError(`${info.operation} was aborted`, { ...info }, { cause: signal.reason }));
        return;
      }
      const onAbort = () => {
        clearTimeout(timer);
        reject(new PlaticAbortError(`${info.operation} was aborted`, { ...info }, { cause: signal?.reason }));
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, ms ?? 0);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  private unexpected(operationId: string, status: number, attempts: number, why: string): PlaticApiError {
    const spec = operations[operationId as OperationId];
    const info: RequestInfo = { operation: operationId, method: spec.method, path: spec.path, attempts };
    return new PlaticApiError(status, { code: "UNEXPECTED_RESPONSE", message: `${operationId}: ${why}`, details: {} }, info, new Headers());
  }
}

type ItemOf<T> = T extends ReadonlyArray<infer Item> ? Item : never;

/**
 * A 3xx: the SDK does not follow it. Following would send the `Authorization` header to wherever the answer points,
 * and the API itself never redirects, so a redirect means `baseUrl` is not the API (a website, a proxy, a typo).
 */
function redirectError(operationId: string, status: number, headers: Headers, url: URL, info: RequestInfo): PlaticApiError {
  let to: string | undefined;
  try {
    const location = headers.get("location");
    if (location) to = new URL(location, url).origin;
  } catch {
    to = undefined;
  }
  const where = to ? ` to ${to}` : "";
  const message = `${operationId}: the server answered ${status || "a redirect"}${where}, which the SDK does not follow so the API key is never sent elsewhere. Check baseUrl.`;
  return new PlaticApiError(status, { code: "UNEXPECTED_REDIRECT", message, details: to ? { location: to } : {} }, info, headers);
}

/** A page in a browser (not a server, a worker or Deno, which may define `window` but not `document`). */
function isBrowser(): boolean {
  const scope = globalThis as { window?: unknown; document?: unknown };
  return typeof scope.window !== "undefined" && typeof scope.document !== "undefined";
}

function parseJson(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isEnvelope(value: unknown): value is { status: "success"; data: unknown; nextPageToken?: unknown } {
  return typeof value === "object" && value !== null && (value as { status?: unknown }).status === "success" && "data" in value;
}

export function positive(name: string, value: number): number {
  if (!Number.isFinite(value) || value <= 0) throw new PlaticUsageError(`${name} must be a positive number`);
  return value;
}

function nonNegative(name: string, value: number): number {
  if (!Number.isFinite(value) || value < 0) throw new PlaticUsageError(`${name} must be zero or more`);
  return value;
}

function retries(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > 10) throw new PlaticUsageError("maxRetries must be an integer from 0 to 10");
  return value;
}
