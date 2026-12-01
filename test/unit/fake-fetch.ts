/** A scripted `fetch` that records every request: no network. */
export interface SentRequest {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: unknown;
  /** A body of bytes (an upload), copied as it was sent. */
  bytes?: Uint8Array;
}

export type Reply = Response | Error | "hang" | ((request: SentRequest) => Response | Error | "hang" | Promise<Response | Error | "hang">);

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

const STATUS_TEXT: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  408: "Request Timeout",
  409: "Conflict",
  410: "Gone",
  412: "Precondition Failed",
  413: "Payload Too Large",
  422: "Unprocessable Entity",
  429: "Too Many Requests",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
};

/** `{ status: "success", data }`. */
export const ok = (data: unknown, status = 200, headers: Record<string, string> = {}) => json(status, { status: "success", data }, headers);
/** A page: `{ status: "success", data: [...], nextPageToken }`. */
export const page = (data: unknown[], nextPageToken: string | null = null) => json(200, { status: "success", data, nextPageToken });
/** No content. */
export const noContent = () => new Response(null, { status: 204 });
/** The API's error: `{ code: <status>, error: "<fixed text>", details: { code, message, ...extra } }`. */
export const fail = (status: number, code: string, message = code, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  json(status, { code: status, error: STATUS_TEXT[status] ?? "Error", details: { code, message, ...extra } }, headers);
/** An error whose `details` is a text, a list of issues, or missing. */
export const failWith = (status: number, details?: unknown, headers: Record<string, string> = {}) =>
  json(status, { code: status, error: STATUS_TEXT[status] ?? "Error", ...(details === undefined ? {} : { details }) }, headers);
/** An answer written before the API's error body (and the fault proxy's): `{ error: CODE, message }`. */
export const legacyFail = (status: number, code: string, message = code) => json(status, { error: code, message });
/** What a lost response looks like to the client: the connection drops. */
export const dropped = () => new TypeError("fetch failed: socket hang up");

export function fakeFetch(...replies: Reply[]) {
  const sent: SentRequest[] = [];
  const queue = [...replies];
  const fetchImpl = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((value, name) => (headers[name] = value));
    const request: SentRequest = {
      method: init.method ?? "GET",
      url: new URL(String(input)),
      headers,
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      ...(init.body instanceof Uint8Array ? { bytes: new Uint8Array(init.body) } : {}),
    };
    sent.push(request);
    let reply = queue.length > 1 ? queue.shift()! : queue[0];
    if (reply === undefined) throw new Error("fakeFetch: no reply scripted");
    if (typeof reply === "function") reply = await reply(request);
    if (reply === "hang") {
      return new Promise<Response>((_, reject) => {
        const signal = init.signal;
        if (signal?.aborted) reject(signal.reason);
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    }
    if (reply instanceof Error) throw reply;
    return reply.clone();
  }) as typeof fetch;
  return { fetch: fetchImpl, sent };
}

/** `METHOD /path` of each request. */
export const calls = (sent: SentRequest[]) => sent.map((r) => `${r.method} ${r.url.pathname}`);
