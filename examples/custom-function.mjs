// @ts-check
// A custom function from start to end: create it as a draft, verify the code, test the draft, publish it and, opted in,
// connect it to a new agent. The code below calls no outside API and reads no secret, so the test runs through the API.
//
//   PLATIC_API_KEY=pl_key_… node examples/custom-function.mjs
//
// To also connect it to a new agent and run the published version by hand:
//
//   PLATIC_EXAMPLE_CONNECT_AGENT=1 PLATIC_API_KEY=pl_key_… node examples/custom-function.mjs
//
// Testing and publishing count toward the workspace's deploys of the day (50), and each run toward its calls. Creates a
// function (and, opted in, an agent) and removes them at the end, even when a step fails.
import { Platic } from "platic-sdk";

const apiKey = process.env.PLATIC_API_KEY;
if (!apiKey) {
  console.error("Set PLATIC_API_KEY to a Platica API key (pl_key_…).");
  process.exit(1);
}
const connectAgent = process.env.PLATIC_EXAMPLE_CONNECT_AGENT === "1";

// The RFC check digit is a fixed calculation: a good fit for a function, with no HTTP call and no secret.
const source = `import { z } from "zod";
import { defineFunction } from "@platica/functions";

const ALPHABET = "0123456789ABCDEFGHIJKLMN&OPQRSTUVWXYZ Ñ";

export default defineFunction({
  input: z.object({
    rfc: z.string().describe("Mexican RFC of a company (12 characters) or a person (13), with its check digit"),
  }),
  async run(input, { log }) {
    const rfc = input.rfc.trim().toUpperCase();
    if (rfc.length !== 12 && rfc.length !== 13) return { valid: false, reason: "length" };
    const padded = rfc.length === 12 ? " " + rfc : rfc;
    let sum = 0;
    for (let i = 0; i < 12; i += 1) sum += ALPHABET.indexOf(padded[i]) * (13 - i);
    const rest = 11 - (sum % 11);
    const digit = rest === 11 ? "0" : rest === 10 ? "A" : String(rest);
    log.info("checked", { length: rfc.length });
    return { valid: digit === padded[12], expected: digit };
  },
});
`;

const platic = new Platic({ apiKey, baseUrl: process.env.PLATIC_BASE_URL });
/** @type {Array<[string, () => Promise<unknown>]>} */
const cleanup = [];

try {
  // 1. A draft: nothing is deployed and no agent sees it yet.
  const fn = await platic.tools.functions.create({
    name: `rfc_check_${Date.now().toString(36)}`,
    description: "Checks whether a Mexican RFC has a valid check digit. Use it before saving a customer's RFC.",
    source,
  });
  cleanup.unshift([`function ${fn.id}`, () => platic.tools.functions.delete(fn.id)]);
  console.log(`function ${fn.toolName}: ${fn.nextStep}`);

  // 2. Verify: compile and check the code without running it. Issues come with their stage and line.
  const check = await platic.tools.functions.verify(fn.id);
  if (!check.ok) {
    for (const issue of check.issues) console.error(`${issue.stage} line ${issue.line ?? "?"}: ${issue.message}`);
    throw new Error("the code did not pass the verification");
  }

  // 3. Test the draft once, deployed apart from any live version. A failure inside the code is an answer, not an error.
  const test = await platic.tools.functions.test(fn.id, { input: { rfc: "XAXX010101000" } });
  console.log(`test: ${test.ok ? JSON.stringify(test.output) : `${test.error?.code}: ${test.error?.message}`} in ${test.durationMs} ms`);
  if (!test.ok) throw new Error("the test did not pass");

  // 4. Publish: a new version, live and enabled in the workspace's catalog.
  const { version, toolId } = await platic.tools.functions.publish(fn.id, { notes: "First version" });
  console.log(`version ${version} is live`);

  if (connectAgent && toolId) {
    // 5. Give it to an agent, and run the published version by hand as the agent would.
    const agent = await platic.agents.create({ name: "RFC checker", instructions: "Check every RFC with your tool before saving it." });
    cleanup.unshift([`agent ${agent.id}`, () => platic.agents.delete(agent.id)]);
    await platic.agents.tools.connect(agent.id, toolId);
    const run = await platic.tools.functions.run(fn.id, { input: { rfc: "XAXX010101000" } });
    console.log(`agent ${agent.id} can call ${fn.toolName}; manual run: ${run.ok ? JSON.stringify(run.output) : run.error?.code}`);
    const { data } = await platic.tools.functions.runs({ functionId: fn.id, limit: 5 });
    console.log(`runs: ${data.map((entry) => `${entry.trigger}:${entry.ok ? "ok" : entry.errorCode}`).join(", ")}`);
  }
} finally {
  await cleanUp(cleanup);
}

/** Runs every step, even when one fails, and says what could not be removed. */
async function cleanUp(/** @type {Array<[string, () => Promise<unknown>]>} */ steps) {
  for (const [label, step] of steps) {
    try {
      await step();
      console.log(`removed ${label}`);
    } catch (error) {
      console.error(`could not remove ${label}: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    }
  }
}
