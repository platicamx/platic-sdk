import { createHmac } from "node:crypto";
import { inspect } from "node:util";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  parseWebhookEvent,
  PlaticError,
  PlaticUsageError,
  verifyWebhookSignature,
  WEBHOOK_SIGNATURE_HEADER,
  WebhookVerificationError,
  type ConversationEmail,
  type EmailBlock,
  type PlaticaWebhookEvent,
  type WebhookEvent,
  type WebhookEventCatalog,
  type WebhookEventOf,
} from "../../src/index.js";

const SECRET = "whsec_test_9f3b2c7d1e";

/** Platica's publisher: HMAC-SHA256 of the JSON body it sends, hex, as `sha256=<hex>`. */
const sign = (body: string | Buffer, secret = SECRET) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

/** A delivery as Platica builds it: the envelope serialized once, the signature over exactly those bytes. */
const deliver = (payload: unknown, secret = SECRET) => {
  const body = JSON.stringify(payload);
  return { body, signature: sign(body, secret) };
};

const messageCreated = {
  id: "evt_01",
  event: "message.created",
  workspaceId: "ws_456",
  timestamp: "2026-05-06T19:00:00.000Z",
  source: "inbound.message.received",
  resourceType: "message",
  resourceId: "msg_789",
  changes: null,
  data: {
    client: { id: "521234567890", phoneNumber: "521234567890", creationDate: null, lastUpdate: null, name: "Juan Pérez", firstname: "Juan", email: null },
    conversation: { id: "conv_123", conversationId: "521234567890", platform: "whatsapp", status: "open" },
    message: { id: "msg_789", content: "Hola, necesito ayuda con mi pedido 📦", contentType: "text", direction: "incoming", role: "user", status: "delivered" },
  },
};

describe("verifyWebhookSignature", () => {
  it("accepts Platica's signature over the raw body, as a string or as bytes", async () => {
    const { body, signature } = deliver(messageCreated);
    const bytes = Buffer.from(body, "utf8");
    for (const payload of [body, bytes, new Uint8Array(bytes), bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)]) {
      await expect(verifyWebhookSignature({ payload, signature, secret: SECRET })).resolves.toBe(true);
    }
  });

  it("reads only a Buffer's own bytes, even when it shares a larger pool", async () => {
    const { body, signature } = deliver(messageCreated);
    const pool = Buffer.from(`garbage-before${body}garbage-after`, "utf8");
    const start = Buffer.byteLength("garbage-before");
    const slice = pool.subarray(start, start + Buffer.byteLength(body));
    expect(slice.byteOffset).toBeGreaterThan(0);
    await expect(verifyWebhookSignature({ payload: slice, signature, secret: SECRET })).resolves.toBe(true);
  });

  it("refuses another secret, a changed body and a body serialized again", async () => {
    const { body, signature } = deliver(messageCreated);
    await expect(verifyWebhookSignature({ payload: body, signature, secret: `${SECRET}x` })).resolves.toBe(false);
    await expect(verifyWebhookSignature({ payload: body.replace("evt_01", "evt_02"), signature, secret: SECRET })).resolves.toBe(false);
    await expect(verifyWebhookSignature({ payload: JSON.stringify(JSON.parse(body), null, 2), signature, secret: SECRET })).resolves.toBe(false);
  });

  it("refuses a signature that differs in its last character", async () => {
    const { body, signature } = deliver(messageCreated);
    const last = signature.at(-1) === "0" ? "1" : "0";
    await expect(verifyWebhookSignature({ payload: body, signature: signature.slice(0, -1) + last, secret: SECRET })).resolves.toBe(false);
  });

  it("a missing or malformed header is false", async () => {
    const { body, signature } = deliver(messageCreated);
    const hex = signature.slice("sha256=".length);
    for (const header of [undefined, null, "", "   ", [], [signature, signature], hex, `sha1=${hex}`, `sha256=${hex.slice(2)}`, `sha256=${"z".repeat(64)}`, `sha256 = ${hex}`]) {
      await expect(verifyWebhookSignature({ payload: body, signature: header, secret: SECRET })).resolves.toBe(false);
    }
  });

  it("takes the header as Node gives it: a string, or a list of one", async () => {
    const { body, signature } = deliver(messageCreated);
    await expect(verifyWebhookSignature({ payload: body, signature: [signature], secret: SECRET })).resolves.toBe(true);
    await expect(verifyWebhookSignature({ payload: body, signature: ` ${signature.toUpperCase().replace("SHA256=", "sha256=")} `, secret: SECRET })).resolves.toBe(true);
    expect(WEBHOOK_SIGNATURE_HEADER).toBe("x-webhook-signature");
  });

  it("a parsed object or an empty secret is a programming error, not a false", async () => {
    const { signature } = deliver(messageCreated);
    await expect(verifyWebhookSignature({ payload: messageCreated as unknown as string, signature, secret: SECRET })).rejects.toThrow(/raw body/);
    await expect(verifyWebhookSignature({ payload: "{}", signature, secret: "" })).rejects.toBeInstanceOf(PlaticUsageError);
    await expect(verifyWebhookSignature(undefined as never)).rejects.toBeInstanceOf(PlaticUsageError);
  });
});

describe("parseWebhookEvent", () => {
  it("returns the event, typed by its name", async () => {
    const { body, signature } = deliver(messageCreated);
    const event: PlaticaWebhookEvent = await parseWebhookEvent({ payload: Buffer.from(body), signature, secret: SECRET });
    expect(event).toEqual(messageCreated);
    if (event.event !== "message.created") throw new Error("expected message.created");
    const narrowed: WebhookEventOf<"message.created"> = event;
    expect(narrowed.data.message.content).toBe("Hola, necesito ayuda con mi pedido 📦");
  });

  for (const [label, delivery, reason] of [
    ["no signature", { ...deliver(messageCreated), signature: undefined }, "missing_signature"],
    ["a malformed signature", { ...deliver(messageCreated), signature: "abc" }, "malformed_signature"],
    ["another secret", deliver(messageCreated, "whsec_other_secret"), "signature_mismatch"],
    ["a signed body that is not JSON", { body: "not json", signature: sign("not json") }, "invalid_payload"],
    ["a signed list", deliver([messageCreated]), "invalid_payload"],
    ["a signed object without id", deliver({ ...messageCreated, id: undefined }), "invalid_payload"],
    ["a signed object without event", deliver({ ...messageCreated, event: 42 }), "invalid_payload"],
  ] as const) {
    it(`refuses ${label} with WebhookVerificationError (${reason})`, async () => {
      const error = await parseWebhookEvent({ payload: delivery.body, signature: delivery.signature, secret: SECRET }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(WebhookVerificationError);
      expect(error).toBeInstanceOf(PlaticError);
      expect((error as WebhookVerificationError).reason).toBe(reason);
      const printed = [String(error), JSON.stringify(error), inspect(error, { depth: 5 })].join("\n");
      expect(printed).not.toContain(SECRET);
      if (delivery.signature && delivery.signature.length > 20) expect(printed).not.toContain(delivery.signature.slice(7));
      expect(printed).not.toContain("necesito ayuda");
    });
  }

  it("refuses signed bytes that are not UTF-8", async () => {
    const bytes = Buffer.from([0x7b, 0xff, 0xfe, 0x7d]);
    const error = await parseWebhookEvent({ payload: bytes, signature: sign(bytes), secret: SECRET }).catch((e: unknown) => e);
    expect(error).toMatchObject({ reason: "invalid_payload" });
  });

  it("a WhatsApp Flows delivery carries the step in data.flowExchange", async () => {
    const flow = {
      id: "8f2c4d6a-1b3e-4f5d-8a9c-2e7b6d1a3f4e",
      event: "whatsapp.flows.screen_advance",
      workspaceId: "ws_456",
      timestamp: "2026-05-06T19:00:30.000Z",
      source: "whatsapp.flows",
      resourceType: "flow_response",
      resourceId: "ZmxvdyQwMQ==",
      changes: null,
      data: {
        client: null,
        conversation: null,
        flow: { id: "flow_doc_abc" },
        flowResponse: null,
        flowExchange: { action: "data_exchange", screen: "WELCOME", version: "3.0", payload: { email: "juan@example.com" } },
      },
    };
    const { body, signature } = deliver(flow);
    const event = await parseWebhookEvent({ payload: body, signature, secret: SECRET });
    if (event.event !== "whatsapp.flows.screen_advance") throw new Error("expected a flow event");
    expect(event.data.flowExchange.payload).toEqual({ email: "juan@example.com" });
  });

  it("an email message carries the email block on the message and on the conversation", async () => {
    const email = {
      subject: "Tu cotización",
      from: { address: "ana@example.com", name: "Ana López" },
      to: ["sales@example.com"],
      cc: [],
      messageId: "<a1@mail>",
      inReplyTo: "<a0@mail>",
      threadId: null,
      text: "Gracias, la reviso",
      html: null,
      attachments: [],
    };
    const conversationEmail = { subject: "Tu cotización", mailbox: "sales@example.com", provider: "domain", contactEmail: "ana@example.com" };
    const payload = {
      ...messageCreated,
      data: {
        ...messageCreated.data,
        conversation: { ...messageCreated.data.conversation, platform: "email", email: conversationEmail },
        message: { ...messageCreated.data.message, content: "Gracias, la reviso", contentType: "email", email },
      },
    };
    const { body, signature } = deliver(payload);
    const event = await parseWebhookEvent({ payload: body, signature, secret: SECRET });
    if (event.event !== "message.created") throw new Error("expected message.created");
    expect(event.data.message.email).toEqual(email);
    expect(event.data.conversation.email).toEqual(conversationEmail);
    expectTypeOf(event.data.message.email).toEqualTypeOf<EmailBlock | null>();
    expectTypeOf(event.data.conversation.email).toEqualTypeOf<ConversationEmail | null>();
  });

  it("a template's review carries the template, Meta's reason and what changed", async () => {
    const rejected = {
      id: "3f0c1b8e9a7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a1f0e9d8c7b6a5f4e3d2c1b",
      event: "template.status.updated",
      workspaceId: "ws_456",
      timestamp: "2026-11-13T17:05:00.000Z",
      source: "inbound.template.status_updated",
      resourceType: "template",
      resourceId: "1234567890",
      changes: { status: { before: "PENDING", after: "REJECTED" } },
      data: {
        template: {
          id: "1234567890",
          name: "aviso_de_envio",
          language: "es_MX",
          category: "UTILITY",
          status: "REJECTED",
          previousStatus: "PENDING",
          quality: null,
          rejectedReason: "TAG_CONTENT_MISMATCH",
          rejectionInfo: { reason: "The content does not match the category.", recommendation: "Choose MARKETING." },
          wabaId: "waba_1",
        },
      },
    };
    const { body, signature } = deliver(rejected);
    const event = await parseWebhookEvent({ payload: body, signature, secret: SECRET });
    expect(event).toEqual(rejected);
    if (event.event !== "template.status.updated") throw new Error("expected a template event");
    const narrowed: WebhookEventOf<"template.status.updated"> = event;
    expect(narrowed.resourceType).toBe("template");
    expect(narrowed.changes.status).toEqual({ before: "PENDING", after: "REJECTED" });
    expect(narrowed.data.template).toMatchObject({ status: "REJECTED", rejectedReason: "TAG_CONTENT_MISMATCH" });
    expectTypeOf(narrowed.source).toEqualTypeOf<"inbound.template.status_updated" | "inbound.template.category_updated" | "inbound.template.quality_updated">();
  });
});

/** The names of `WebhookEvent`, without the open `string` that keeps new events of the API typed. */
type KnownEvent<T> = T extends unknown ? (string extends T ? never : T) : never;

describe("the webhook events the SDK knows", () => {
  const EVENTS = [
    "conversation.created",
    "conversation.status.updated",
    "conversation.operation.updated",
    "conversation.owners.updated",
    "conversation.tags.updated",
    "conversation.expired",
    "message.created",
    "message.updated",
    "message.deleted",
    "comment.created",
    "comment.updated",
    "comment.deleted",
    "client.created",
    "client.updated",
    "client.owners.updated",
    "client.tags.updated",
    "client.customFields.updated",
    "referral.received",
    "whatsapp.flows.init",
    "whatsapp.flows.screen_advance",
    "whatsapp.flows.back",
    "whatsapp.flows.exchanges",
    "case.created",
    "case.updated",
    "case.assigned",
    "case.note.created",
    "case.closed",
    "template.status.updated",
  ] as const;

  it("are the 28 of the API's catalog, and each one has its typed event", () => {
    expect(EVENTS).toHaveLength(28);
    expect(new Set(EVENTS).size).toBe(28);
    expectTypeOf<(typeof EVENTS)[number]>().toEqualTypeOf<KnownEvent<WebhookEvent>>();
    // `whatsapp.flows.exchanges` is a subscription to the three steps of a flow: deliveries name the step.
    expectTypeOf<Exclude<KnownEvent<WebhookEvent>, "whatsapp.flows.exchanges">>().toEqualTypeOf<PlaticaWebhookEvent["event"]>();
    expectTypeOf<keyof WebhookEventCatalog["categories"]>().toEqualTypeOf<"conversation" | "message" | "comment" | "client" | "ads" | "whatsappFlow" | "case" | "template">();
  });
});
