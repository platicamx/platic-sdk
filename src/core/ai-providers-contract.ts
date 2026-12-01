/*
 * The workspace's own keys for AI providers (`/v1/ai-providers`): agents run that provider's models with the
 * workspace's account instead of Platica's. The route has no OpenAPI yet: the types are written from the API's route
 * handler, which forwards to Platica and answers the provider as Platica shows it. A key goes in and never comes out:
 * no answer carries it.
 */

/** The providers whose models a workspace can run with its own key. */
export const AI_PROVIDER_IDS = ["openai", "google", "anthropic", "xai"] as const;

/** `openai` (GPT), `google` (Gemini), `anthropic` (Claude) or `xai` (Grok). */
export type AiProviderId = (typeof AI_PROVIDER_IDS)[number];

/**
 * What agents do while the key does not work: answer with Platica's account (`platform`, which uses AI credits; the
 * models that run only with an own key stop answering) or not answer with this provider's models at all (`none`).
 */
export type AiProviderFallback = "platform" | "none";

/**
 * The workspace's key for the provider: `not_connected` (no key), `verifying` (being tested), `connected` (it works),
 * `invalid` (the last test failed: `lastError` says why) or `disabled`.
 */
export type AiProviderStatus = "not_connected" | "verifying" | "connected" | "invalid" | "disabled";

/** One model of the provider, and whether the workspace's key runs it. */
export interface AiProviderModel {
  /** Such as `claude-sonnet-5-5`. */
  id: string;
  name: string;
  /** `available` (the key runs it), `unavailable` (it does not: `code` says why) or `unverified` (no test of the current key said yet). */
  status: "available" | "unavailable" | "unverified";
  /** Why the key does not run it, such as `AUTH_OR_PERMISSION` or `MODEL_OR_DEPLOYMENT_NOT_FOUND`. Null otherwise. */
  code: string | null;
  /** Platica never runs it with its own account: it answers only with the workspace's key. */
  ownKeyOnly: boolean;
}

/** A provider Platica supports, with the state of the workspace's key. Every method of `aiProviders` answers it. */
export interface AiProvider {
  provider: AiProviderId;
  /** `OpenAI`, `Google`, `Anthropic` or `xAI`. */
  name: string;
  status: AiProviderStatus;
  /**
   * Why the key fails, in one word: `ok`, `key_rejected` (the provider refuses it), `no_credit` (the account has no
   * balance) or `no_model_access` (the key cannot run the models). Null without a key.
   */
  health: "ok" | "key_rejected" | "no_credit" | "no_model_access" | null;
  /** Null while no key is connected. */
  fallback: AiProviderFallback | null;
  /** ISO 8601: the last test of the key. */
  lastVerifiedAt: string | null;
  /** Why the last test failed, such as `AUTH_INVALID` or `QUOTA_OR_RATE_LIMIT`. Null when it works or was never tested. */
  lastError: string | null;
  /**
   * The secret of `/v1/secrets` that holds the key (`Llave de OpenAI`…). Null without a key, or for a credential that
   * may not see the workspace's secrets.
   */
  secretName: string | null;
  /** Every model of the provider: the ones Platica offers, and any other the key was tested with. */
  models: AiProviderModel[];
}

/** What `aiProviders.connect` sends. */
export interface ConnectAiProviderParams {
  /** The provider's API key, up to 4 096 characters. Stored encrypted as a workspace secret; never returned. */
  value: string;
  /** Without it, the provider keeps the one it had, or `platform` when it is new. */
  fallback?: AiProviderFallback;
}

/** What `aiProviders.update` changes. The key stays as it is. */
export interface UpdateAiProviderParams {
  fallback: AiProviderFallback;
}
