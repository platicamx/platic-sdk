import { PlaticError, PlaticUsageError } from "./core/errors.js";
import type { PlaticaWebhookEvent } from "./core/webhook-events-contract.js";

/**
 * Verifying the deliveries of a Platica webhook. Platica signs each delivery whose webhook has a signing secret (the
 * `secret` of `webhooks.create`, or a secret bound to the `webhook.secret` slot) with HMAC-SHA256 over the raw body,
 * and sends it as `X-Webhook-Signature: sha256=<hex>`.
 *
 * The signature covers the body only. No timestamp is signed apart from the body's own `timestamp` field, so a
 * captured delivery can be replayed: deduplicate by the event's `id` (the same event may also arrive more than once),
 * and treat an old `timestamp` with suspicion if your use needs it.
 */

/** The header that carries the signature, as Node's `req.headers` names it. */
export const WEBHOOK_SIGNATURE_HEADER = "x-webhook-signature";

const PREFIX = "sha256=";
const HEX_SHA256 = /^[0-9a-fA-F]{64}$/;

/** What a delivery is checked with. */
export interface VerifyWebhookSignatureParams {
  /**
   * The body exactly as it arrived: a string or its bytes (`Buffer`, `Uint8Array`, `ArrayBuffer`). Not a parsed
   * object: parsing and serializing again changes the bytes, and the signature no longer matches. In Express, use
   * `express.raw({ type: "application/json" })` on the webhook route.
   */
  payload: string | Uint8Array | ArrayBuffer;
  /** The `X-Webhook-Signature` header: `req.headers["x-webhook-signature"]`, or `request.headers.get(…)`. */
  signature: string | readonly string[] | null | undefined;
  /** The webhook's signing secret. It is only used to compute the HMAC: never logged, never in an error. */
  secret: string;
}

/** Why `parseWebhookEvent` refused a delivery. */
export type WebhookVerificationFailure = "missing_signature" | "malformed_signature" | "signature_mismatch" | "invalid_payload";

/**
 * A delivery that did not pass `parseWebhookEvent`: answer it with `401` and do not act on it. `reason` says why; the
 * message never contains the secret, the signature or the body.
 */
export class WebhookVerificationError extends PlaticError {
  override name = "WebhookVerificationError";
  constructor(
    message: string,
    readonly reason: WebhookVerificationFailure,
  ) {
    super(message);
  }
}

/**
 * Whether `signature` is Platica's signature of `payload` with `secret`. The comparison is constant-time (Web Crypto's
 * HMAC verify). A missing or malformed header is `false`, as is a signature made with another secret or over other
 * bytes. Throws `PlaticUsageError` only for a programming error: a payload that is not a string or bytes, or an empty
 * secret.
 *
 * ```ts
 * const ok = await verifyWebhookSignature({ payload: rawBody, signature: req.headers["x-webhook-signature"], secret });
 * ```
 *
 * Signatures carry no timestamp, so they do not stop a replay: deduplicate by the event's `id`.
 */
export async function verifyWebhookSignature(params: VerifyWebhookSignatureParams): Promise<boolean> {
  return (await check(params)) === null;
}

/**
 * Verifies a delivery and returns its event, typed by `event`. Throws `WebhookVerificationError` when the signature is
 * missing, malformed or does not match, or when the signed body is not a Platica event; act on the event only after
 * this returns.
 *
 * ```ts
 * const event = await parseWebhookEvent({ payload: rawBody, signature: req.headers["x-webhook-signature"], secret });
 * if (event.event === "message.created") console.log(event.data.message.content);
 * ```
 *
 * Signatures carry no timestamp, so they do not stop a replay, and the same event may arrive more than once:
 * deduplicate by `event.id`.
 */
export async function parseWebhookEvent(params: VerifyWebhookSignatureParams): Promise<PlaticaWebhookEvent> {
  const failure = await check(params);
  if (failure) throw new WebhookVerificationError(MESSAGES[failure], failure);
  let event: unknown;
  try {
    event = JSON.parse(typeof params.payload === "string" ? params.payload : new TextDecoder("utf-8", { fatal: true }).decode(bytesOf(params.payload)));
  } catch {
    throw new WebhookVerificationError(MESSAGES.invalid_payload, "invalid_payload");
  }
  const fields = event as Partial<Record<"id" | "event" | "workspaceId" | "timestamp", unknown>> | null;
  if (
    typeof event !== "object" ||
    fields === null ||
    Array.isArray(event) ||
    typeof fields.id !== "string" ||
    typeof fields.event !== "string" ||
    typeof fields.workspaceId !== "string"
  ) {
    throw new WebhookVerificationError(MESSAGES.invalid_payload, "invalid_payload");
  }
  return event as PlaticaWebhookEvent;
}

const MESSAGES: Record<WebhookVerificationFailure, string> = {
  missing_signature: "The delivery has no X-Webhook-Signature header: the webhook has no signing secret, or the request is not from Platica",
  malformed_signature: "X-Webhook-Signature is not sha256=<64 hex characters>",
  signature_mismatch: "X-Webhook-Signature does not match the body: the secret is not this webhook's, or the body was changed (verify the raw body, before any JSON parsing)",
  invalid_payload: "The signed body is not a Platica webhook event (JSON with id, event and workspaceId)",
};

/** null when the signature is valid; otherwise why not. */
async function check(params: VerifyWebhookSignatureParams): Promise<WebhookVerificationFailure | null> {
  if (!params || typeof params !== "object") throw new PlaticUsageError("Pass { payload, signature, secret }");
  const { payload, secret } = params;
  if (typeof secret !== "string" || secret === "") throw new PlaticUsageError("secret must be the webhook's signing secret, a non-empty string");
  if (typeof payload !== "string" && !(payload instanceof ArrayBuffer) && !ArrayBuffer.isView(payload)) {
    throw new PlaticUsageError("payload must be the raw body as a string or bytes, not a parsed object: serializing it again changes the bytes and the signature cannot match");
  }
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new PlaticUsageError("Web Crypto (globalThis.crypto.subtle) is not available in this runtime");

  let header: unknown = params.signature;
  if (Array.isArray(header)) header = header.length === 1 ? (header as unknown[])[0] : undefined;
  if (typeof header !== "string" || header.trim() === "") return "missing_signature";
  const value = header.trim();
  if (!value.startsWith(PREFIX)) return "malformed_signature";
  const hex = value.slice(PREFIX.length);
  if (!HEX_SHA256.test(hex)) return "malformed_signature";

  const encoder = new TextEncoder();
  const key = await subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const data = typeof payload === "string" ? encoder.encode(payload) : bytesOf(payload);
  const valid = await subtle.verify("HMAC", key, hexBytes(hex), data);
  return valid ? null : "signature_mismatch";
}

/** The bytes of a payload, without copying, and only the view's own bytes (a `Buffer` may share a larger pool). */
function bytesOf(payload: Uint8Array | ArrayBuffer | ArrayBufferView): Uint8Array<ArrayBuffer> {
  if (payload instanceof ArrayBuffer) return new Uint8Array(payload);
  return new Uint8Array(payload.buffer as ArrayBuffer, payload.byteOffset, payload.byteLength);
}

function hexBytes(hex: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
