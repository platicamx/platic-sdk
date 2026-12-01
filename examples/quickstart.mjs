// @ts-check
// Quickstart: create an agent, talk to it twice, delete it.
//
//   PLATIC_API_KEY=pl_key_… node examples/quickstart.mjs
//
// Creates one agent and deletes it at the end, even when a step fails. Each chat turn uses the workspace's credit.
import { Platic } from "platic-sdk";

const apiKey = process.env.PLATIC_API_KEY;
if (!apiKey) {
  console.error("Set PLATIC_API_KEY to a Platica API key (pl_key_…).");
  process.exit(1);
}

const platic = new Platic({ apiKey, baseUrl: process.env.PLATIC_BASE_URL });

const agent = await platic.agents.create({
  name: "Quickstart",
  instructions: "You answer questions about Acme's plans: Basic ($10 a month, up to 5 people), Team ($50, up to 30) and Enterprise (priced on request). Be brief.",
});
console.log(`created agent ${agent.id}`);

try {
  // A new chat: the agent answers within the request.
  const turn = await platic.chat.send({ agentId: agent.id, message: "Which plan fits a team of 25?" });
  for (const reply of turn.messages) console.log(`agent: ${textOf(reply.content)}`);

  // The same chat: send its conversationId with the next message.
  const next = await platic.chat.send({ conversationId: turn.conversationId, message: "And how much is it?" });
  for (const reply of next.messages) console.log(`agent: ${textOf(reply.content)}`);
} finally {
  await platic.agents.delete(agent.id);
  console.log(`deleted agent ${agent.id}`);
}

/** A reply's text; replies that are not text (an image, a file) carry the platform's object. */
function textOf(/** @type {unknown} */ content) {
  return typeof content === "string" ? content : JSON.stringify(content);
}
