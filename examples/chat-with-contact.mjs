// @ts-check
// Your application talks to an agent as one of your contacts, then reads the chat back.
//
//   PLATIC_API_KEY=pl_key_… node examples/chat-with-contact.mjs
//
// `client.id` is your own stable id of the person: with it, Platic uses exactly that contact and matches nothing else.
// Without an id, Platic continues as the contact that has the `phoneNumber` or `email` you send, so send those without
// an id only when your application has verified them.
//
// Creates an agent and a contact with a made-up id, and removes both at the end, even when a step fails.
import { isInternalMessage, Platic } from "platic-sdk";

const apiKey = process.env.PLATIC_API_KEY;
if (!apiKey) {
  console.error("Set PLATIC_API_KEY to a Platic API key (pl_key_…).");
  process.exit(1);
}

const platic = new Platic({ apiKey, baseUrl: process.env.PLATIC_BASE_URL });

const agent = await platic.agents.create({
  name: "Order status",
  instructions: "You help customers of Acme with their orders. Greet them by their first name. Be brief.",
});
/** @type {string | undefined} */
let contactId;

try {
  const client = { id: `example-${Date.now()}`, name: "Ana López", firstname: "Ana" };
  const turn = await platic.chat.send({ agentId: agent.id, client, message: "Hi! Where is my order?" });
  contactId = turn.clientId;
  for (const reply of turn.messages) console.log(`agent: ${textOf(reply.content)}`);

  // Instructions for this turn only: the agent's configuration and later turns do not keep them.
  const next = await platic.chat.send({
    conversationId: turn.conversationId,
    message: "It is order 1001.",
    additionalInstructions: "Order 1001 left the warehouse today and arrives in two days.",
  });
  for (const reply of next.messages) console.log(`agent: ${textOf(reply.content)}`);

  // The chat's public history. Older servers also list tool calls and events: isInternalMessage skips them.
  const chat = await platic.chat.get(turn.id);
  for (const message of chat.messages) {
    if (!isInternalMessage(message)) console.log(`${message.role}: ${textOf(message.content)}`);
  }
} finally {
  if (contactId) await platic.clients.delete(contactId);
  await platic.agents.delete(agent.id);
  console.log("removed the example's agent and contact");
}

function textOf(/** @type {unknown} */ content) {
  return typeof content === "string" ? content : JSON.stringify(content);
}
