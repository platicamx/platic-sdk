import type { MessageAttachment } from "./generated/conversations.js";

/*
 * Helpers for the messages Platic sends to webhooks (`data.message`) and answers in `chat.get`. Both work on the record
 * of servers deployed before `attachments`, `sender` and `internal` existed, too.
 */

/** What `isInternalMessage` reads of a message. */
export interface InternalMessageFields {
  internal?: boolean | null;
  role?: string | null;
  contentType?: string | null;
}

/** What `messageAttachments` reads of a message. */
export interface AttachmentMessageFields {
  attachments?: readonly MessageAttachment[] | null;
  files?: readonly unknown[] | null;
  images?: readonly unknown[] | null;
}

/**
 * Whether a message is internal to Platic and not part of the conversation the contact sees: `internal: true`, a
 * `role` other than `user` and `assistant` (`tool`, `event`, `system`…), or a `tool_call`. Skip these when forwarding
 * messages to a contact. A message without `role` (a V2 message read with `fields`) is not judged by it.
 *
 * ```ts
 * if (event.event === "message.created" && !isInternalMessage(event.data.message)) forward(event.data.message);
 * ```
 */
export function isInternalMessage(message: InternalMessageFields): boolean {
  if (message.internal === true) return true;
  if (message.role !== undefined && message.role !== "user" && message.role !== "assistant") return true;
  return message.contentType === "tool_call";
}

/**
 * The files of a message, each once: its `attachments` when the server sends them, otherwise built from the older
 * `files` and `images` (each item a URL or an object with `url`). An item without an `http(s)` URL is left out.
 */
export function messageAttachments(message: AttachmentMessageFields): MessageAttachment[] {
  if (message.attachments) return [...message.attachments];
  const out: MessageAttachment[] = [];
  const seen = new Set<string>();
  const add = (item: unknown, fallback: MessageAttachment["type"] | null) => {
    const attachment = legacyAttachment(item, fallback);
    if (!attachment || seen.has(attachment.url)) return;
    seen.add(attachment.url);
    out.push(attachment);
  };
  for (const item of message.images ?? []) add(item, "image");
  for (const item of message.files ?? []) add(item, null);
  return out;
}

const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "heic", "heif", "bmp", "svg"]);
const VIDEO_EXT = new Set(["mp4", "mov", "webm", "m4v", "3gp", "mkv", "avi"]);
const AUDIO_EXT = new Set(["mp3", "m4a", "ogg", "oga", "opus", "wav", "aac", "weba", "flac", "amr"]);
const TYPES = new Set(["image", "audio", "video", "document"]);

function legacyAttachment(item: unknown, fallback: MessageAttachment["type"] | null): MessageAttachment | null {
  const fields: Record<string, unknown> = typeof item === "string" ? { url: item } : isRecord(item) ? item : {};
  const url = text(fields.url);
  if (!url || !/^https?:\/\//i.test(url)) return null;
  const mimeType = text(fields.mimeType) ?? text(fields.mime) ?? text(fields.contentType);
  const name = text(fields.name) ?? text(fields.filename) ?? text(fields.fileName) ?? text(fields.title);
  return { type: typeOf(text(fields.type), mimeType, url, fallback), url, mimeType, name, caption: text(fields.caption) };
}

function typeOf(declared: string | null, mimeType: string | null, url: string, fallback: MessageAttachment["type"] | null): MessageAttachment["type"] {
  const kind = declared?.toLowerCase();
  if (kind && TYPES.has(kind)) return kind as MessageAttachment["type"];
  if (kind === "file") return byMime(mimeType) ?? byExtension(url) ?? "document";
  if (kind === "sticker") return "image";
  return byMime(mimeType) ?? fallback ?? byExtension(url) ?? "document";
}

function byMime(mimeType: string | null): MessageAttachment["type"] | null {
  const mime = mimeType?.toLowerCase() ?? "";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return mime ? "document" : null;
}

function byExtension(url: string): MessageAttachment["type"] | null {
  let path = url;
  try {
    path = new URL(url).pathname;
  } catch {
    // Keep the text as it is.
  }
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  if (IMAGE_EXT.has(ext)) return "image";
  if (VIDEO_EXT.has(ext)) return "video";
  if (AUDIO_EXT.has(ext)) return "audio";
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
