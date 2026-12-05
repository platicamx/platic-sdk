import { createHmac } from "node:crypto";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  isInternalMessage,
  messageAttachments,
  parseWebhookEvent,
  type ChatMessage,
  type ConversationMessage,
  type MessageAttachment,
  type WebhookMessage,
} from "../../src/index.js";

/** `data.message` as servers before `attachments`, `sender` and `internal` send it. */
const legacyMessage = (overrides: Partial<WebhookMessage> = {}): WebhookMessage => ({
  id: "msg_1",
  content: "Hola",
  email: null,
  contentBlocks: [],
  contentType: "text",
  creationDate: "2026-12-04T10:00:00.000Z",
  direction: "incoming",
  files: [],
  images: [],
  owner: null,
  lastUpdate: null,
  role: "user",
  status: "received",
  ...overrides,
});

const photo: MessageAttachment = { type: "image", url: "https://cdn.example.com/a.jpg", mimeType: "image/jpeg", name: null, caption: null };

describe("isInternalMessage", () => {
  it("trusts internal: true from the server", () => {
    expect(isInternalMessage({ ...legacyMessage({ role: "assistant" }), internal: true })).toBe(true);
  });

  it("keeps messages of the contact and of the brand", () => {
    expect(isInternalMessage({ ...legacyMessage(), internal: false })).toBe(false);
    expect(isInternalMessage(legacyMessage({ role: "assistant", direction: "outgoing" }))).toBe(false);
  });

  it("decides old payloads by role and contentType", () => {
    expect(isInternalMessage(legacyMessage({ role: "tool" }))).toBe(true);
    expect(isInternalMessage(legacyMessage({ role: "event" }))).toBe(true);
    expect(isInternalMessage(legacyMessage({ role: "system" }))).toBe(true);
    expect(isInternalMessage(legacyMessage({ role: null }))).toBe(true);
    expect(isInternalMessage(legacyMessage({ role: "assistant", contentType: "tool_call", content: "Tool call: buscar" }))).toBe(true);
  });

  it("does not judge a V2 message read without role", () => {
    const message: ConversationMessage = { id: "m1", content: "Hola" };
    expect(isInternalMessage(message)).toBe(false);
  });

  it("reads the older chat.get record", () => {
    const older: ChatMessage = { id: "m1", role: "tool", content: null, creationDate: "2026-12-01T00:00:00.000Z", toolCalls: [] };
    expect(isInternalMessage(older)).toBe(true);
  });
});

describe("messageAttachments", () => {
  it("returns attachments when the server sends them, as a copy", () => {
    const attachments = [photo];
    const result = messageAttachments({ attachments, images: ["https://cdn.example.com/other.jpg"] });
    expect(result).toEqual([photo]);
    expect(result).not.toBe(attachments);
    expect(messageAttachments({ attachments: [], files: ["https://cdn.example.com/x.pdf"] })).toEqual([]);
  });

  it("derives them from legacy images and files", () => {
    const result = messageAttachments(
      legacyMessage({
        images: ["https://cdn.example.com/a.jpg", { url: "https://cdn.example.com/b.png", caption: " Mira " }],
        files: [
          "https://cdn.example.com/a.jpg",
          { url: "https://cdn.example.com/doc", mimeType: "application/pdf", fileName: "Factura.pdf" },
          { url: "https://cdn.example.com/voice", mime: "audio/ogg" },
          { url: "https://cdn.example.com/clip", contentType: "video/mp4", filename: "clip.mp4" },
          { url: "https://cdn.example.com/menu.webp", title: "Menú" },
          { url: "https://cdn.example.com/notes.mp3?sig=1" },
          { url: "https://cdn.example.com/movie.mov" },
          { url: "https://cdn.example.com/report.bin" },
          { url: "https://cdn.example.com/s", type: "sticker" },
          { url: "https://cdn.example.com/f.mp4", type: "file" },
          { url: "https://cdn.example.com/g", type: "file" },
          { url: "https://cdn.example.com/h", type: "VIDEO" },
          { url: "https://cdn.example.com/i.jpg", type: "unknown", name: "foto" },
        ],
      }),
    );
    expect(result.map((a) => [a.type, a.url])).toEqual([
      ["image", "https://cdn.example.com/a.jpg"],
      ["image", "https://cdn.example.com/b.png"],
      ["document", "https://cdn.example.com/doc"],
      ["audio", "https://cdn.example.com/voice"],
      ["video", "https://cdn.example.com/clip"],
      ["image", "https://cdn.example.com/menu.webp"],
      ["audio", "https://cdn.example.com/notes.mp3?sig=1"],
      ["video", "https://cdn.example.com/movie.mov"],
      ["document", "https://cdn.example.com/report.bin"],
      ["image", "https://cdn.example.com/s"],
      ["video", "https://cdn.example.com/f.mp4"],
      ["document", "https://cdn.example.com/g"],
      ["video", "https://cdn.example.com/h"],
      ["image", "https://cdn.example.com/i.jpg"],
    ]);
    expect(result[0]).toEqual({ type: "image", url: "https://cdn.example.com/a.jpg", mimeType: null, name: null, caption: null });
    expect(result[1]?.caption).toBe("Mira");
    expect(result[2]).toMatchObject({ mimeType: "application/pdf", name: "Factura.pdf" });
    expect(result[4]?.name).toBe("clip.mp4");
    expect(result[5]?.name).toBe("Menú");
    expect(result[13]?.name).toBe("foto");
  });

  it("leaves out items without an http(s) URL", () => {
    expect(messageAttachments({ files: [null, 3, ["https://x.test/a"], { url: "" }, { url: "data:image/png;base64,AA" }, "gs://bucket/x", "nota"] })).toEqual([]);
    expect(messageAttachments({})).toEqual([]);
    expect(messageAttachments({ attachments: null, files: null, images: null })).toEqual([]);
  });

  it("keeps a URL it cannot parse as it is", () => {
    expect(messageAttachments({ files: ["https://[bad.jpg"] })).toEqual([{ type: "image", url: "https://[bad.jpg", mimeType: null, name: null, caption: null }]);
  });
});

describe("message shapes", () => {
  it("parses a message.created with attachments, sender and internal", async () => {
    const secret = "whsec_test_media";
    const payload = JSON.stringify({
      id: "evt_1",
      event: "message.created",
      workspaceId: "ws_1",
      timestamp: "2026-12-04T10:00:00.000Z",
      source: "app.message.sent",
      resourceType: "message",
      resourceId: "msg_2",
      changes: null,
      data: {
        client: { id: "c1", phoneNumber: null, creationDate: null, lastUpdate: null, name: null, firstname: null, email: null },
        conversation: {},
        message: {
          ...legacyMessage({ role: "assistant", direction: "outgoing", content: "", contentType: "image", images: ["https://cdn.example.com/a.jpg"] }),
          attachments: [photo],
          sender: { type: "member", id: "user_1" },
          internal: false,
        },
      },
    });
    const signature = `sha256=${createHmac("sha256", secret).update(payload).digest("hex")}`;
    const event = await parseWebhookEvent({ payload, signature, secret });
    if (event.event !== "message.created") throw new Error("unexpected event");
    const message = event.data.message;
    expect(isInternalMessage(message)).toBe(false);
    expect(messageAttachments(message)).toEqual([photo]);
    expect(message.sender).toEqual({ type: "member", id: "user_1" });
  });

  it("types a chat message as the V2 record with creationDate", () => {
    expectTypeOf<ChatMessage["attachments"]>().toEqualTypeOf<MessageAttachment[] | undefined>();
    expectTypeOf<ChatMessage["creationDate"]>().toEqualTypeOf<string | null | undefined>();
    expectTypeOf<ChatMessage["createdAt"]>().toEqualTypeOf<ConversationMessage["createdAt"]>();
    expectTypeOf<WebhookMessage["internal"]>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<MessageAttachment["caption"]>().toEqualTypeOf<string | null>();
  });
});
