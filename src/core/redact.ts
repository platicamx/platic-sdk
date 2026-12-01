/*
 * Keeps credentials out of what the SDK throws. The API key and the secret values a call sends (a secret's `value`,
 * a webhook's signing `secret`, header values of tools and webhooks) are replaced by `[REDACTED]` in an error answer
 * before it becomes an error's `message` and `details`, and in the `cause` of a failed request.
 */

export const REDACTED = "[REDACTED]";

const MAX_DEPTH = 8;
/**
 * Shorter values are not looked for: they would match ordinary words and blank out every message, and a credential
 * that short protects nothing anyway.
 */
export const MIN_SECRET_LENGTH = 6;

/** The strings among `values` worth looking for, without repeats, the longest first (a value inside another goes last). */
export function secretList(...values: unknown[]): string[] {
  const found = values.filter((value): value is string => typeof value === "string" && value.length >= MIN_SECRET_LENGTH);
  return [...new Set(found)].sort((a, b) => b.length - a.length);
}

/** `text` with every value of `secrets` (a `secretList`) replaced. */
export function redactText(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const secret of secrets) if (out.includes(secret)) out = out.split(secret).join(REDACTED);
  return out;
}

/** A copy of plain data with every string redacted, keys included; anything that is not plain data is kept as is. */
export function redactDeep(value: unknown, secrets: readonly string[], depth = 0): unknown {
  if (typeof value === "string") return redactText(value, secrets);
  if (!secrets.length || depth >= MAX_DEPTH || typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) return value.map((item) => redactDeep(item, secrets, depth + 1));
  const proto = Object.getPrototypeOf(value) as unknown;
  if (proto !== Object.prototype && proto !== null) return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) out[redactText(key, secrets)] = redactDeep(item, secrets, depth + 1);
  return out;
}

/**
 * The `cause` of a failed request, safe to keep: the same value when no credential appears in it (its message, stack,
 * own fields or causes), otherwise a copy with every credential replaced. A custom `fetch` could put the request's
 * headers in its error; this keeps the key out of `error.cause` and out of anything that logs it.
 */
export function redactCause(cause: unknown, secrets: readonly string[], depth = 0): unknown {
  if (!secrets.length || !mentions(cause, secrets, depth)) return cause;
  if (!(cause instanceof Error)) return redactDeep(cause, secrets, depth);
  const copy = new Error(redactText(cause.message, secrets));
  copy.name = cause.name;
  copy.stack = cause.stack === undefined ? undefined : redactText(cause.stack, secrets);
  for (const [key, item] of Object.entries(cause)) {
    if (key !== "cause") (copy as unknown as Record<string, unknown>)[redactText(key, secrets)] = redactDeep(item, secrets);
  }
  if (cause.cause !== undefined) copy.cause = redactCause(cause.cause, secrets, depth + 1);
  return copy;
}

function mentions(value: unknown, secrets: readonly string[], depth: number): boolean {
  if (typeof value === "string") return secrets.some((secret) => value.includes(secret));
  if (depth >= MAX_DEPTH || typeof value !== "object" || value === null) return false;
  if (value instanceof Error) {
    if (mentions(value.message, secrets, depth) || mentions(value.stack, secrets, depth)) return true;
    if (mentions(value.cause, secrets, depth + 1)) return true;
  }
  try {
    return Object.entries(value).some(([key, item]) => mentions(key, secrets, depth) || mentions(item, secrets, depth + 1));
  } catch {
    return false;
  }
}
