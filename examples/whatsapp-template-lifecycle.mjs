// @ts-check
// WhatsApp message templates: list them, create one for Meta's review, and send an approved one.
//
//   PLATIC_API_KEY=pl_key_… node examples/whatsapp-template-lifecycle.mjs
//
// By default it only reads: your WhatsApp numbers and your templates. Two steps act on Meta and only run when you ask:
//
//   PLATIC_EXAMPLE_CREATE_TEMPLATE=1   creates a template (Meta reviews it), shows its status and deletes it at Meta.
//                                       A workspace with several WhatsApp Business accounts also needs
//                                       PLATIC_EXAMPLE_WABA_ID=…: without it the error lists the accounts to pick from.
//   PLATIC_EXAMPLE_SEND_TO=5215512345678 PLATIC_EXAMPLE_CHANNEL_ID=wb-… PLATIC_EXAMPLE_TEMPLATE=order_update
//                                       sends that approved template, with its example values or with
//                                       PLATIC_EXAMPLE_TEMPLATE_PARAMS="Ana,1001", to that number. This is a real
//                                       WhatsApp message and Meta charges for it.
import { Platic, PlaticApiError } from "platic-sdk";

const apiKey = process.env.PLATIC_API_KEY;
if (!apiKey) {
  console.error("Set PLATIC_API_KEY to a Platica API key (pl_key_…).");
  process.exit(1);
}

const platic = new Platic({ apiKey, baseUrl: process.env.PLATIC_BASE_URL });

// 1. Your WhatsApp numbers: their `prefixedChannelId` (`wb-…`) is the `channelId` messages are sent from.
const channels = await platic.channels.list();
for (const channel of channels.filter((c) => c.prefixedChannelId?.startsWith("wb-"))) {
  console.log(`channel ${channel.prefixedChannelId} ${channel.displayPhoneNumber ?? ""} (${channel.health.state})`);
}

// 2. Your templates and where Meta's review stands. An account that could not be read is in `warnings`, not hidden.
const { templates, warnings } = await platic.whatsapp.templates.list();
for (const template of templates.slice(0, 20)) console.log(`template ${template.name} [${template.language}] ${template.category} ${template.status}`);
console.log(`${templates.length} templates`);
for (const warning of warnings) console.warn(`${warning.wabaId ? `WhatsApp account ${warning.wabaId}: ` : ""}${warning.code} ${warning.message}`);

// 3. Opt in: create a template for review, then delete it.
if (process.env.PLATIC_EXAMPLE_CREATE_TEMPLATE === "1") {
  const name = `sdk_example_${Date.now()}`;
  const wabaId = process.env.PLATIC_EXAMPLE_WABA_ID || undefined;
  /** @type {import("platic-sdk").WhatsAppTemplateWrite} */
  let created;
  try {
    created = await platic.whatsapp.templates.create({
      name,
      language: "en_US",
      category: "UTILITY",
      components: [{ type: "BODY", text: "Hi {{1}}, your order {{2}} is ready for pickup.", example: { body_text: [["Ana", "1001"]] } }],
      wabaId,
    });
  } catch (error) {
    // Several accounts and none chosen: `details.available` lists them so you can pick one.
    if (error instanceof PlaticApiError && error.code === "WABA_REQUIRED") {
      console.error(`This workspace has several WhatsApp Business accounts. Set PLATIC_EXAMPLE_WABA_ID to one of: ${error.details.available?.join(", ")}`);
      process.exit(1);
    }
    throw error;
  }
  try {
    console.log(`created ${created.name}: ${created.status}. ${created.nextStep}`);
    const read = await platic.whatsapp.templates.get(name, { language: "en_US", wabaId: created.wabaId });
    console.log(`read back: ${read.status} (languages: ${read.languages.join(", ")})`);
  } finally {
    const deleted = await platic.whatsapp.templates.delete(name, { wabaId });
    console.log(`deleted ${deleted.name} (${deleted.deleted.length} language versions)`);
  }
}

// 4. Opt in: send an approved template to one number.
const to = process.env.PLATIC_EXAMPLE_SEND_TO;
const channelId = process.env.PLATIC_EXAMPLE_CHANNEL_ID;
const templateName = process.env.PLATIC_EXAMPLE_TEMPLATE;
if (to && channelId && templateName) {
  const template = await platic.whatsapp.templates.get(templateName);
  if (template.status !== "APPROVED") throw new Error(`${templateName} is ${template.status || "not reviewed"}: only an approved template can be sent`);
  const params = process.env.PLATIC_EXAMPLE_TEMPLATE_PARAMS?.split(",").map((value) => value.trim());
  // `api_example` is a ready `template` filled with the examples: replace the values you need.
  const sent = await platic.messages.sendTemplate({ channelId, conversationId: to, template: { ...template.api_example, ...(params ? { params } : {}) } });
  console.log(`message ${sent.messageId}: ${sent.status}`);
} else if (to || channelId || templateName) {
  console.error("To send, set all three: PLATIC_EXAMPLE_SEND_TO, PLATIC_EXAMPLE_CHANNEL_ID and PLATIC_EXAMPLE_TEMPLATE.");
  process.exitCode = 1;
}
