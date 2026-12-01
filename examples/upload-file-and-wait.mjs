// @ts-check
// Add a document to the workspace's library, wait until it is ready, and give it to an agent.
//
//   PLATIC_API_KEY=pl_key_… node examples/upload-file-and-wait.mjs ./pricing.pdf
//
// Without a path it adds a short text instead. Files up to 1 MiB go inline; bigger ones (up to 50 MiB) go through an
// upload session the SDK opens and fills for you. Creates a file and an agent, and removes both at the end, even when a
// step fails.
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { Platic } from "platic-sdk";

const apiKey = process.env.PLATIC_API_KEY;
if (!apiKey) {
  console.error("Set PLATIC_API_KEY to a Platica API key (pl_key_…).");
  process.exit(1);
}

const platic = new Platic({ apiKey, baseUrl: process.env.PLATIC_BASE_URL });
const path = process.argv[2];

// 1. Create the file. The API accepts it at once and processes it in a job.
const accepted = path
  ? await platic.files.createFile({ data: await readFile(path), fileName: basename(path) })
  : await platic.files.createText({
      title: "Acme plans",
      text: "# Acme plans\n\n- Basic: $10 a month, up to 5 people.\n- Team: $50 a month, up to 30 people.\n- Enterprise: priced on request.",
    });
console.log(`file ${accepted.fileId}, job ${accepted.uploadId}`);

/** @type {string | undefined} */
let agentId;
try {
  // 2. Wait for the job: parsing, chunking and embedding. A failed job is returned, not thrown.
  const job = await platic.files.waitForJob(accepted.fileId, accepted.uploadId, { timeoutMs: 5 * 60_000 });
  if (job.status !== "ready") throw new Error(`the file could not be processed: ${job.error?.code ?? job.status}`);
  console.log("file ready");

  // 3. Give it to an agent, and ask about it.
  const agent = await platic.agents.create({ name: "Library example", instructions: "Answer only from your files. Be brief." });
  agentId = agent.id;
  const link = await platic.agents.files.connect(agent.id, accepted.fileId);
  console.log(`agent ${agent.id} uses the file (${link.state})`);

  const turn = await platic.chat.send({ agentId: agent.id, message: "Summarize what your file says in two sentences." });
  for (const reply of turn.messages) console.log(`agent: ${typeof reply.content === "string" ? reply.content : JSON.stringify(reply.content)}`);
} finally {
  if (agentId) await platic.agents.delete(agentId);
  // `delete` confirms the agents that still use the file for you.
  await platic.files.delete(accepted.fileId);
  console.log("removed the example's agent and file");
}
