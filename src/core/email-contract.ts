/*
 * The email shapes shared by messages, conversations and webhooks, written by hand from the API's contract for email
 * (`POST /v1/messages/email` and the `email` block of messages and conversations). Fields the API adds later reach you
 * at runtime even when they are not typed here.
 */

/** An email address with the name that came with it. */
export interface EmailAddress {
  address: string;
  /** The display name, or null when the email had none. */
  name: string | null;
}

/** A file of an email. `name`, `size` and `url` are null when Platica does not know them. */
export interface EmailAttachment {
  name: string | null;
  /** MIME type, such as `application/pdf`. */
  type: string | null;
  /** Bytes. */
  size: number | null;
  url: string | null;
}

/**
 * The `email` block of a message on an email channel (Gmail, Outlook or a mailbox on the workspace's own domain); null
 * on any other message.
 * Every key is always present: what is not known is null, and `cc` and `attachments` are empty lists. Messages saved
 * before the block existed come with it too, rebuilt from what Platica stored.
 */
export interface EmailBlock {
  subject: string | null;
  from: EmailAddress | null;
  /** Recipient addresses. */
  to: string[];
  /** Copied addresses; Platica does not send copies (no cc or bcc), it only shows the ones that arrive. */
  cc: string[];
  /** The `Message-ID` header, such as `<abc@mail.example>`. */
  messageId: string | null;
  /** The `In-Reply-To` header: the email this one answers. */
  inReplyTo: string | null;
  /** The provider's thread id, or null. */
  threadId: string | null;
  /** Plain text. A message's `content` carries the same text. */
  text: string | null;
  html: string | null;
  attachments: EmailAttachment[];
}

/**
 * A mailbox: a Gmail or Outlook account, or `domain`, a mailbox on the workspace's own domain (`em-<address>`), whichever
 * provider sends it. A conversation says which in `email.provider`; a channel does not (`isEmailMailbox` tells a
 * mailbox apart).
 */
export type EmailMailboxKind = "gmail" | "outlook" | "domain";

/** Who provides an email channel: an `EmailMailboxKind`. New values may appear. */
export type EmailProvider = EmailMailboxKind | (string & {});

/**
 * The `email` block of a conversation on an email channel; null when `platform` is not `email`. Each email thread is a
 * conversation of its own.
 */
export interface ConversationEmail {
  /** The thread's subject, without leading `Re:` or `Fwd:`. */
  subject: string | null;
  /** The workspace's mailbox, such as `sales@example.com`. */
  mailbox: string | null;
  provider: EmailProvider | null;
  /** The contact's address. */
  contactEmail: string | null;
}
