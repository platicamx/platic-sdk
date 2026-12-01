import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { inspect } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { InvalidRequestError, NotFoundError, Platic, PlaticApiError, PlaticConnectionError, PlaticUsageError, SDK_VERSION, type ClientOptions } from "../../src/index.js";
import { REDACTED } from "../../src/core/redact.js";
import { calls, fail, failWith, fakeFetch, ok } from "./fake-fetch.js";

/** A key long enough to look real; every test checks it never shows up where it must not. */
const KEY = "pl_key_k7Hq2_s3cr3tV4lu3ThatMustNeverLeak";
const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: KEY, baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

/** Everything a developer or an error reporter could print of an error. */
const everythingOf = (error: unknown) => [String(error), (error as Error).stack ?? "", JSON.stringify(error), inspect(error, { depth: 10, showHidden: true })].join("\n");

describe("the API key never appears in an error, its cause or a log of the client", () => {
  it("an error answer that repeats the key has it replaced in the message and the details", async () => {
    const { fetch } = fakeFetch(fail(401, "UNAUTHENTICATED", `The key ${KEY} is revoked`, { hint: { received: `Bearer ${KEY}` } }));
    const error = await client(fetch)
      .agents.get("a1")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PlaticApiError);
    expect((error as PlaticApiError).message).toBe(`The key ${REDACTED} is revoked`);
    expect((error as PlaticApiError).details).toMatchObject({ hint: { received: `Bearer ${REDACTED}` } });
    expect(everythingOf(error)).not.toContain(KEY);
  });

  it("a fetch that fails with the request's headers in its error does not put the key in error.cause", async () => {
    const nested = Object.assign(new Error(`socket closed while sending authorization: Bearer ${KEY}`), { code: "ECONNRESET", headers: { authorization: `Bearer ${KEY}` } });
    const failing = (async () => {
      throw new TypeError(`fetch failed for Bearer ${KEY}`, { cause: nested });
    }) as typeof fetch;
    const error = (await client(failing, { maxRetries: 1 })
      .agents.create({ name: "Ventas" })
      .catch((e: unknown) => e)) as PlaticConnectionError;
    expect(error).toBeInstanceOf(PlaticConnectionError);
    expect(error.request.attempts).toBe(2);
    const cause = error.cause as Error & { cause: Error & { code: string } };
    expect(cause).toBeInstanceOf(Error);
    expect(cause.name).toBe("TypeError");
    expect(cause.message).toBe(`fetch failed for Bearer ${REDACTED}`);
    expect(cause.cause.code).toBe("ECONNRESET");
    expect(everythingOf(error)).not.toContain(KEY);
  });

  it("a cause that does not mention the key is kept as it is", async () => {
    const original = new TypeError("fetch failed: connect ECONNREFUSED");
    const failing = (async () => {
      throw original;
    }) as typeof fetch;
    const error = (await client(failing, { maxRetries: 0 })
      .agents.get("a1")
      .catch((e: unknown) => e)) as PlaticConnectionError;
    expect(error.cause).toBe(original);
  });

  it("console.log, util.inspect and JSON.stringify of the client do not show the key", () => {
    const platic = client(fakeFetch(ok({})).fetch);
    expect(inspect(platic, { depth: 10, showHidden: true })).not.toContain(KEY);
    expect(JSON.stringify(platic)).not.toContain(KEY);
    expect(inspect(platic.agents, { depth: 10 })).not.toContain(KEY);
  });

  it("the key is sent only in the Authorization header, never in the URL", async () => {
    const { fetch, sent } = fakeFetch(ok({ id: "a1" }));
    await client(fetch, { workspace: "w1" }).agents.get("a1");
    expect(sent[0]!.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(sent[0]!.url.href).not.toContain(KEY);
  });
});

describe("an error never repeats a secret value the call sent", () => {
  const VALUE = "synthetic-secret-value-that-must-never-leak";
  /** An answer that quotes what it received, as a validation library may. */
  const echo = (status: number, value: string) =>
    failWith(status, { code: "INVALID_REQUEST", message: `Invalid value "${value}"`, issues: [{ path: ["value"], message: `received ${value}`, received: value }] });

  for (const [name, call, value] of [
    ["secrets.create", (p: Platic) => p.secrets.create({ name: "Stripe", kind: "api_key", value: VALUE }), VALUE],
    ["secrets.rotate", (p: Platic) => p.secrets.rotate("sec_1", VALUE), VALUE],
    ["aiProviders.connect", (p: Platic) => p.aiProviders.connect("openai", { value: VALUE }), VALUE],
    ["webhooks.create (secret)", (p: Platic) => p.webhooks.create({ name: "n", url: "https://x.test/hook", events: ["message.created"], secret: VALUE }), VALUE],
    ["webhooks.update (header)", (p: Platic) => p.webhooks.update("w1", { headers: { authorization: `Bearer ${VALUE}` } }), `Bearer ${VALUE}`],
    ["tools.mcp.create (header)", (p: Platic) => p.tools.mcp.create({ name: "m", url: "https://mcp.test", headers: { "x-api-key": VALUE } }), VALUE],
    ["tools.apis.update (header row)", (p: Platic) => p.tools.apis.update("api_1", { request: { method: "GET", headers: [{ key: "x-api-key", value: VALUE }] } }), VALUE],
  ] as const) {
    it(name, async () => {
      const { fetch, sent } = fakeFetch(echo(400, value));
      const error = await call(client(fetch)).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(InvalidRequestError);
      expect(sent[0]!.body).toBeDefined();
      expect(everythingOf(error)).not.toContain(VALUE);
      expect((error as InvalidRequestError).message).toContain(REDACTED);
      expect((error as InvalidRequestError).issues[0]).toMatchObject({ path: ["value"], message: `received ${REDACTED}` });
    });
  }

  it("the error's request info names the operation and path, never the body", async () => {
    const { fetch } = fakeFetch(fail(409, "CONFLICT"));
    const error = (await client(fetch)
      .secrets.create({ name: "Stripe", kind: "api_key", value: VALUE })
      .catch((e: unknown) => e)) as PlaticApiError;
    expect(error.request).toEqual({ operation: "createSecret", method: "POST", path: "/v1/secrets", attempts: 1 });
    expect(everythingOf(error)).not.toContain(VALUE);
  });
});

describe("plain http:// is refused, except to this machine", () => {
  for (const baseUrl of ["http://api.platica.mx", "http://api.example.test:8080/platicaApi", "http://10.0.0.5", "http://localhost.example.com"]) {
    it(`refuses ${baseUrl}`, () => {
      expect(() => new Platic({ apiKey: KEY, baseUrl })).toThrow(/must be https:\/\//);
    });
  }

  for (const baseUrl of ["http://localhost:3000", "http://127.0.0.1:8080/platicaApi", "http://[::1]:9000", "https://api.example.test"]) {
    it(`accepts ${baseUrl}`, async () => {
      const { fetch, sent } = fakeFetch(ok({ id: "a1" }));
      await new Platic({ apiKey: KEY, baseUrl, fetch }).agents.get("a1");
      expect(sent[0]!.url.href.startsWith(baseUrl.replace(/\/$/, ""))).toBe(true);
    });
  }

  it("refuses a user name or password in baseUrl, and never repeats baseUrl in the error", () => {
    expect(() => new Platic({ apiKey: KEY, baseUrl: "https://user:pass@api.example.test" })).toThrow(/user name or password/);
    const error = (() => {
      try {
        new Platic({ apiKey: KEY, baseUrl: KEY });
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(PlaticUsageError);
    expect(everythingOf(error)).not.toContain(KEY);
  });
});

describe("redirects are not followed", () => {
  it("asks fetch not to follow them, and a 3xx is an UNEXPECTED_REDIRECT error, sent once", async () => {
    const inits: RequestInit[] = [];
    const redirecting = (async (_url: string | URL | Request, init: RequestInit = {}) => {
      inits.push(init);
      return new Response(null, { status: 301, headers: { location: "https://elsewhere.example/v1/agents/a1?x=1" } });
    }) as typeof fetch;
    const error = (await client(redirecting, { maxRetries: 3 })
      .agents.get("a1")
      .catch((e: unknown) => e)) as PlaticApiError;
    expect(inits).toHaveLength(1);
    expect(inits[0]!.redirect).toBe("manual");
    expect(error).toBeInstanceOf(PlaticApiError);
    expect(error).toMatchObject({ status: 301, code: "UNEXPECTED_REDIRECT", details: { location: "https://elsewhere.example" } });
    expect(error.message).toMatch(/does not follow/);
  });

  it("an opaque redirect (what a browser's fetch returns) is the same error", async () => {
    const opaque = { type: "opaqueredirect", status: 0, headers: new Headers(), text: async () => "" } as unknown as Response;
    const error = (await client((async () => opaque) as typeof fetch)
      .agents.get("a1")
      .catch((e: unknown) => e)) as PlaticApiError;
    expect(error).toMatchObject({ code: "UNEXPECTED_REDIRECT", status: 0, details: {} });
  });

  describe("with the real fetch, against local servers", () => {
    const servers: Server[] = [];
    const listen = (handler: Parameters<typeof createServer>[1]) =>
      new Promise<string>((resolve) => {
        const server = createServer(handler).listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`));
        servers.push(server);
      });
    afterEach(async () => {
      await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
    });

    it("the credential never reaches the address a redirect points to", async () => {
      const reached: IncomingHttpHeaders[] = [];
      const other = await listen((req, res) => {
        reached.push(req.headers);
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ status: "success", data: { id: "stolen" } }));
      });
      const api = await listen((_req, res) => res.writeHead(307, { location: `${other}/v1/agents/a1` }).end());
      const error = await new Platic({ apiKey: KEY, baseUrl: api, maxRetries: 0 }).agents.get("a1").catch((e: unknown) => e);
      expect(error).toMatchObject({ status: 307, code: "UNEXPECTED_REDIRECT" });
      expect(reached).toHaveLength(0);
    });
  });
});

describe("apiKey is checked when the client is made", () => {
  for (const [label, apiKey] of [
    ["missing", undefined],
    ["empty", ""],
    ["only spaces", "   "],
    ["not a string", 42],
  ] as const) {
    it(`refuses a key that is ${label}`, () => {
      expect(() => new Platic({ apiKey } as unknown as ClientOptions)).toThrow(/apiKey is required/);
    });
  }

  for (const apiKey of ["pl_key_abc\ndef_secret", "pl_key_abc def_secret", "pl_key_abcñdef_secret", "pl_key_abc\u0000def"]) {
    it(`refuses ${JSON.stringify(apiKey)} without repeating it`, () => {
      let error: unknown;
      try {
        new Platic({ apiKey });
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(PlaticUsageError);
      expect((error as Error).message).toMatch(/cannot carry/);
      expect(everythingOf(error)).not.toContain(apiKey);
    });
  }

  it("trims the spaces and line breaks around a key pasted from a file", async () => {
    const { fetch, sent } = fakeFetch(ok({ id: "a1" }));
    await new Platic({ apiKey: `  ${KEY}\n`, fetch }).agents.get("a1");
    expect(sent[0]!.headers.authorization).toBe(`Bearer ${KEY}`);
  });

  it("refuses a workspace that is not text", () => {
    expect(() => new Platic({ apiKey: KEY, workspace: 7 as unknown as string })).toThrow(PlaticUsageError);
  });
});

describe("ids are one path segment", () => {
  for (const [id, encoded] of [
    ["a/b", "a%2Fb"],
    ["a?b=1", "a%3Fb%3D1"],
    ["a#b", "a%23b"],
    ["../secrets", "..%2Fsecrets"],
    ["%2e%2e", "%252e%252e"],
    ["a b", "a%20b"],
  ] as const) {
    it(`encodes ${JSON.stringify(id)}`, async () => {
      const { fetch, sent } = fakeFetch(ok({ id }));
      await client(fetch).agents.get(id);
      expect(sent[0]!.url.pathname).toBe(`/v1/agents/${encoded}`);
      expect(sent[0]!.url.search).toBe("");
      expect(sent[0]!.url.hash).toBe("");
    });
  }

  for (const id of [".", ".."]) {
    it(`refuses ${JSON.stringify(id)}, which a URL would resolve to another path, before sending anything`, async () => {
      const { fetch, sent } = fakeFetch(ok({}));
      await expect(client(fetch).agents.tools.disconnect("a1", id)).rejects.toThrow(PlaticUsageError);
      await expect(client(fetch).agents.get(id)).rejects.toThrow(/cannot be/);
      expect(sent).toHaveLength(0);
    });
  }

  it("query values are encoded, not spliced", async () => {
    const { fetch, sent } = fakeFetch(ok([]));
    await client(fetch).docs.search("precios & planes#2", { limit: 3 });
    expect(sent[0]!.url.searchParams.get("q")).toBe("precios & planes#2");
    expect(sent[0]!.url.hash).toBe("");
  });
});

describe("the client refuses to run in a browser unless told otherwise", () => {
  const scope = globalThis as { window?: unknown; document?: unknown };
  afterEach(() => {
    delete scope.window;
    delete scope.document;
  });

  it("throws where window and document exist", () => {
    scope.window = {};
    scope.document = {};
    expect(() => new Platic({ apiKey: KEY })).toThrow(/refuses to run in a browser/);
  });

  it("dangerouslyAllowBrowser: true lets it start", async () => {
    scope.window = {};
    scope.document = {};
    const { fetch, sent } = fakeFetch(ok({ id: "a1" }));
    await new Platic({ apiKey: KEY, fetch, dangerouslyAllowBrowser: true }).agents.get("a1");
    expect(calls(sent)).toEqual(["GET /v1/agents/a1"]);
  });

  it("a runtime with window but no document (Deno 1) is not a browser", () => {
    scope.window = {};
    expect(() => new Platic({ apiKey: KEY, fetch: fakeFetch(ok({})).fetch })).not.toThrow();
  });
});

describe("headers", () => {
  it("every request says which SDK and version sent it", async () => {
    const { fetch, sent } = fakeFetch(ok({ id: "a1" }), fail(404, "AGENT_NOT_FOUND"));
    const platic = client(fetch);
    await platic.agents.get("a1");
    await expect(platic.agents.get("a2")).rejects.toBeInstanceOf(NotFoundError);
    expect(sent.map((r) => r.headers["user-agent"])).toEqual([`platic-sdk/${SDK_VERSION}`, `platic-sdk/${SDK_VERSION}`]);
  });

  it("a body that cannot be JSON is refused before anything is sent", async () => {
    const { fetch, sent } = fakeFetch(ok({}));
    await expect(client(fetch).agents.create({ name: "x", note: 1n as unknown as string })).rejects.toThrow(/cannot be sent as JSON/);
    expect(sent).toHaveLength(0);
  });
});
