// @ts-check
// Edit → publish → restore → rollback of an agent with platic-sdk.
//
//   PLATIC_API_KEY=pl_key_… PLATIC_BASE_URL=https://… node edit-publish-restore-rollback.mjs
//
// It creates a new agent and moves only that agent, always by its id: nothing has to be read before a change.
// Each step checks what the API answered.
import assert from "node:assert/strict";
import { ConflictError, Platic } from "platic-sdk";

const platic = new Platic({
  apiKey: process.env.PLATIC_API_KEY ?? "",
  baseUrl: process.env.PLATIC_BASE_URL, // https://api.platica.mx when not set
});

// 1. Create. The agent is born published: v1 is both its draft and its publication.
const agent = await platic.agents.create({ name: `SDK example ${new Date().toISOString()}`, instructions: "You are the sales assistant." });
assert.equal(agent.publication.versionId, "v1");

// 2. Change the draft. This saves v2; production keeps answering with v1.
const saved = await platic.agents.draft.update(agent.id, { instructions: "You are the sales assistant. Answer briefly.", note: "First prompt" });
assert.equal(saved.version.versionId, "v2");
assert.equal((await platic.agents.publication.get(agent.id)).publication.versionId, "v1");

// 3. Publish the draft. From the next message the agent answers with v2.
const published = await platic.agents.publish(agent.id, { note: "Go live" });
assert.equal(published.publication.versionId, "v2");

// 4. Restore v1 into the draft. It becomes v3; production still runs v2.
const restored = await platic.agents.draft.restore(agent.id, { versionId: "v1" });
assert.equal(restored.version.restoredFromVersionId, "v1");
assert.equal((await platic.agents.publication.get(agent.id)).publication.versionId, "v2");

// 5. Roll production back to v1, a version that was published before.
const rolledBack = await platic.agents.rollback(agent.id, { versionId: "v1" });
assert.equal(rolledBack.publication.versionId, "v1");

// 6. Rolling back to a version never published is a conflict you can see, and nothing changes.
try {
  await platic.agents.rollback(agent.id, { versionId: "v3" });
  assert.fail("v3 was never published");
} catch (error) {
  if (!(error instanceof ConflictError)) throw error;
  assert.equal(error.code, "NOT_PREVIOUSLY_PUBLISHED");
}

const versions = [];
for await (const version of platic.agents.versions.iterate(agent.id)) versions.push(version.versionId);
const history = [];
for await (const entry of platic.agents.publications.iterate(agent.id)) history.push(`${entry.action} ${entry.versionId}`);
assert.deepEqual(versions, ["v3", "v2", "v1"]);
assert.deepEqual(history, ["rollback v1", "publish v2", "create v1"]);

console.log(JSON.stringify({ agentId: agent.id, versions, history }));
