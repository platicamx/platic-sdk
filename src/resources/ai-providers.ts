import type { AiProvider, AiProviderId, ConnectAiProviderParams, UpdateAiProviderParams } from "../core/ai-providers-contract.js";
import type { CallOptions, Transport } from "../core/http.js";

/**
 * `/v1/ai-providers`: the workspace's own keys for OpenAI, Google, Anthropic and xAI. With a key connected, agents run
 * that provider's models with the workspace's account instead of Platica's, and the models that run only with an own
 * key (`ownKeyOnly`) become available. Every method answers the provider with the state of its key and of each model.
 * With a key `connected`, agents may also add fallback models of their own (`fallbackModels` in
 * `agents.draft.update`); without one, adding a fallback the agent did not have is `InvalidConfigError`
 * `MODEL_FALLBACKS_REQUIRE_OWN_KEY`.
 *
 * The key is stored encrypted as a workspace secret (it shows in `secrets.list`), authorized for that provider only,
 * and never returned. The SDK keeps it out of every error, like a secret's value. Connecting or verifying tests it with
 * one short generation per model, which spends a few tokens of the workspace's account; the API allows 10 tests per
 * hour per provider (`RateLimitError` `VERIFICATION_RATE_LIMITED` past that).
 *
 * Errors: `InvalidRequestError` `INVALID_REQUEST` (a missing or too long `value`, an unknown `fallback`) or
 * `INVALID_PROVIDER`;
 * `PermissionDeniedError` `FORBIDDEN` (no permission over the workspace's secrets), `INSUFFICIENT_SCOPE` (an OAuth
 * token without the write scope) or `READ_ONLY_CREDENTIAL`; `NotFoundError` `PROVIDER_NOT_FOUND` (no key connected);
 * `ServiceUnavailableError` `VERIFICATION_FAILED` (the test could not run: read the provider before trying again) or
 * `TRANSPORT_UNAVAILABLE`.
 */
export class AiProviders {
  constructor(private readonly transport: Transport) {}

  /**
   * The four providers, each with the state of the workspace's key: `not_connected` when it has none, `connected` when
   * agents can use it (and add fallback models of their own). One list, no pages.
   */
  async list(options: CallOptions = {}): Promise<AiProvider[]> {
    return this.transport.data("listAiProviders", {}, options);
  }

  /**
   * Connects the provider's key, or replaces it (the previous one is revoked), and tests it before answering. A key that
   * does not work is not an error: it answers `status: "invalid"` with `lastError`, and each model says whether the key
   * runs it. Waits up to 210 s by default. Sent once, never retried: each attempt stores another secret and spends
   * a test; after a timeout or a lost answer, read it with `list` first.
   */
  async connect(provider: AiProviderId, params: ConnectAiProviderParams, options: CallOptions = {}): Promise<AiProvider> {
    return this.transport.data("connectAiProvider", { params: { provider }, body: params }, options);
  }

  /**
   * Tests the stored key again and answers the provider with `status` and `models` up to date. `NotFoundError`
   * `PROVIDER_NOT_FOUND` without a key. Waits up to 210 s by default. Sent once, never retried: each test spends tokens.
   */
  async verify(provider: AiProviderId, options: CallOptions = {}): Promise<AiProvider> {
    return this.transport.data("verifyAiProvider", { params: { provider } }, options);
  }

  /** Changes what agents do while the key does not work (`fallback`); the key stays. `NotFoundError` `PROVIDER_NOT_FOUND` without a key. */
  async update(provider: AiProviderId, changes: UpdateAiProviderParams, options: CallOptions = {}): Promise<AiProvider> {
    return this.transport.data("updateAiProvider", { params: { provider }, body: changes }, options);
  }

  /**
   * Stops using the key: its authorization is revoked and the provider answers `not_connected`. The models that run only
   * with an own key stop answering. The secret stays in `/v1/secrets` (`secrets.delete` removes it). Disconnecting a
   * provider without a key changes nothing.
   */
  async disconnect(provider: AiProviderId, options: CallOptions = {}): Promise<AiProvider> {
    return this.transport.data("disconnectAiProvider", { params: { provider } }, options);
  }
}
