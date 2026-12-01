/*
 * Types of `/v1/webchats`, written by hand from the API's OpenAPI document `webchats-v1.json` and its route handlers:
 * scripts/generate.mjs does not take that document yet (openapi/SOURCE.md says why). Every answer comes in the
 * envelope. Fields the API adds later reach you at runtime even when they are not typed here.
 */
import type { ChannelHealth } from "./channels-contract.js";

/** Where a web chat shows: the widget in your site (`embed`), a page hosted by Platica (`page`) or both (`both`). */
export const WEBCHAT_MODES = ["embed", "page", "both"] as const;

export type WebChatMode = (typeof WEBCHAT_MODES)[number];

/** The fields of one section of `config`, with the names of the web chat service. */
export type WebChatConfigSection = { [field: string]: unknown };

/**
 * How the chat looks and behaves, with the names of the web chat service. Each section is typed at its first level;
 * `webchats.get` shows every field of each one with its current value. The images (`content.assistantImage`,
 * `content.operatorFallbackImage`, `launcher.iconUrl`, `suggestedMessages.logoUrl`, `suggestedMessages.cards[].imageUrl`)
 * are public https URLs that the service downloads and processes on every change of `config`.
 */
export interface WebChatConfig {
  /** On or paused. With `false`, once published, it does not show (`health` `paused`). */
  enabled: boolean;
  /** Lets the agent answer with components such as the carousel: `enabled` and `tokens.carousel.enabled`. */
  interactiveResponses: WebChatConfigSection;
  /**
   * What the visitor can attach: images (`enabled`, `maxFiles`, `maxFileBytes`, `maxMessageBytes`, `acceptedTypes`),
   * `documents`, `audio` and `voiceNotes`.
   */
  attachments: WebChatConfigSection;
  /**
   * The floating button: `position`, `shape`, `size`, `radius`, `offsetX`, `offsetY`, `backgroundColor`, `iconColor`,
   * an optional `iconUrl`, `iconAlt`, `ariaLabel`, `shadow`, `pulse` and `badge`.
   */
  launcher: WebChatConfigSection;
  /** The floating window: `width`, `height`, `gap`, `mobileBreakpoint`, `zIndex` and `allowFullscreen`. `path` is always `/chat`. */
  window: WebChatConfigSection;
  /** The chat inside a container of your page (`embed.inline`): `height`, `minHeight`, `border` and `shadow`. */
  inline: WebChatConfigSection;
  /**
   * `mode` (`light` or `dark`), `primary`, `radius`, `font` (`system`, `rounded`, `editorial`), the 17 `colors` and
   * `visualEffects`. Changing `primary` does not recolor `colors`: `colors.sendBackground` and `colors.online` keep
   * the color they had until you change them.
   */
  appearance: WebChatConfigSection;
  /**
   * Texts and images the visitor sees: `assistantName`, `welcomeTitle`, `welcomeMessage`, `placeholder`, `onlineLabel`,
   * `offlineLabel`, `offlineMessage`, `prechatTitle`, `startButtonLabel`, and the optional `assistantImage`,
   * `operatorFallbackName` and `operatorFallbackImage`.
   */
  content: WebChatConfigSection;
  /** A home screen of suggested messages: `enabled`, `title`, `subtitle`, an optional `logoUrl` and up to 5 `cards`. */
  suggestedMessages: WebChatConfigSection;
  /**
   * A form before chatting: `enabled`, `pageTitle`, `pageSubtitle`, `requestName`, `requestEmail`, `requestPhone` and
   * up to 12 `fields`. Changing `fields` without the three `request*` recomputes them from the field ids `name`,
   * `email` and `phone`.
   */
  prechat: WebChatConfigSection;
  /** `status`: `online`, or `offline` to show the out-of-hours texts. */
  availability: WebChatConfigSection;
  /**
   * `rememberOpen` (keeps the chat open if the visitor left it open) and `displayRules`: per domain, `includePaths`
   * and `excludePaths` decide on which paths the widget shows.
   */
  behavior: WebChatConfigSection;
}

/**
 * Part of `config` (JSON merge patch, RFC 7396): only the sections and fields you send change, objects merge, lists
 * are replaced whole and `null` removes an optional field. On `create`, what is missing takes Platica's defaults; on
 * `update`, it merges over the draft and waits for `publish`.
 */
export type WebChatConfigPatch = Partial<WebChatConfig>;

/** How to put the web chat in front of visitors. What its `mode` leaves out is `null`. */
export interface WebChatEmbed {
  /** The public key the snippets carry (`wc_pub_…`). */
  publicKey: string | null;
  /** The floating launcher, to paste in the site's HTML before `</body>`. Only with `mode` `embed` or `both`. */
  script: string | null;
  /** The chat inside a container of the page, instead of the launcher. Only with `mode` `embed` or `both`. */
  inline: string | null;
  /** The page hosted by Platica, to share or open. Only with `mode` `page` or `both`. */
  pageUrl: string | null;
}

/**
 * A web chat: the widget in your site, a page hosted by Platica, or both. It is a channel too: its `id` (`wc-…`) is
 * the one `channels.list` shows.
 */
export interface WebChat {
  /** The channel id (`wc-…`). */
  id: string;
  /** Seen only in Platica. */
  name: string | null;
  /** The agent that answers its conversations; `null`, none. */
  agentId: string | null;
  mode: WebChatMode;
  /** Where the widget may load. Empty: on no site. */
  allowedDomains: string[];
  /** The draft: what `publish` would put live. `enabled` and `behavior.displayRules` included. */
  config: WebChatConfig | null;
  /** It has been published at least once. */
  published: boolean;
  /** The draft of `config` differs from what is live: `publish` puts it live. */
  hasUnpublishedChanges: boolean;
  embed: WebChatEmbed;
  /**
   * The same `health` as `channels.get`, read from the draft: `config.enabled: false` is `paused` even before
   * publishing, and a web chat turned off with `channels.disconnect` is `disconnected` until `publish`.
   */
  health: ChannelHealth;
  creationDate: string | null;
  lastUpdate: string | null;
  /** What follows, in English. */
  nextStep: string;
}

/** `webchats.delete`: deleted for good. */
export interface WebChatDeletion {
  id: string;
  deleted: true;
  /** What follows, in English. */
  nextStep: string;
}

/** What `webchats.create` takes. The web chat is born published. */
export interface CreateWebChatParams {
  /** 1 to 200 characters. Also the assistant's name the visitor sees, until `config.content.assistantName` changes. */
  name: string;
  /** The agent that answers it. Default `null`: none. */
  agentId?: string | null;
  /** Default `both`. */
  mode?: WebChatMode;
  /**
   * Up to 50 domains where the widget may load, normalized (lowercase, no protocol, no path, no repeats);
   * `*.example.com` and `localhost:5173` are accepted. Without `config.behavior.displayRules`, it shows on every path
   * of these domains.
   */
  allowedDomains?: string[];
  /** Only what differs from Platica's defaults. */
  config?: WebChatConfigPatch;
}

/** The changes `webchats.update` takes; at least one. */
export interface UpdateWebChatParams {
  /** 1 to 200 characters. Applies at once. */
  name?: string;
  /** Applies at once: the next conversation is answered by that agent. `null` leaves it without one. */
  agentId?: string | null;
  /** Applies at once: `embed` changes in the same answer. */
  mode?: WebChatMode;
  /**
   * Applies at once, up to 50. Without `config.behavior.displayRules` in the same change, the draft's rules follow the
   * new domains (kept for the domains that stay, every path for the new ones) and wait for `publish`.
   */
  allowedDomains?: string[];
  /** Saved in the draft (`hasUnpublishedChanges: true`) until `publish`. */
  config?: WebChatConfigPatch;
}
