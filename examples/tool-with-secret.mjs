// @ts-check
// A custom API tool whose credential lives in a secret: the tool names a slot, the secret fills it, and the token
// never appears in the tool's definition or in what the API returns.
//
//   PLATIC_API_KEY=pl_key_… node examples/tool-with-secret.mjs
//
// By default it only builds the request (`dryRun`): nothing outside Platica is called. To call your API for real,
// enable the tool and connect it to an agent, point it at an API you own:
//
//   PLATIC_EXAMPLE_REAL_TEST=1 \
//   PLATIC_EXAMPLE_API_URL=https://api.your-company.com/orders \
//   PLATIC_EXAMPLE_API_TOKEN=… \
//   node examples/tool-with-secret.mjs
//
// Creates a secret and a tool (and, with the real test, an agent) and removes them at the end, even when a step fails.
import { Platic } from "platic-sdk";

const apiKey = process.env.PLATIC_API_KEY;
if (!apiKey) {
  console.error("Set PLATIC_API_KEY to a Platica API key (pl_key_…).");
  process.exit(1);
}
const realTest = process.env.PLATIC_EXAMPLE_REAL_TEST === "1";
const apiUrl = process.env.PLATIC_EXAMPLE_API_URL ?? "https://api.example.com/orders";
const apiToken = process.env.PLATIC_EXAMPLE_API_TOKEN ?? "example-token-not-a-real-credential";
if (realTest && !process.env.PLATIC_EXAMPLE_API_URL) {
  console.error("PLATIC_EXAMPLE_REAL_TEST=1 calls a real API: set PLATIC_EXAMPLE_API_URL (and PLATIC_EXAMPLE_API_TOKEN) to one you own.");
  process.exit(1);
}

const platic = new Platic({ apiKey, baseUrl: process.env.PLATIC_BASE_URL });
/** @type {Array<[string, () => Promise<unknown>]>} */
const cleanup = [];

try {
  // 1. The credential, stored once. Its value is never returned by the API.
  const secret = await platic.secrets.create({ name: `Orders API token ${Date.now()}`, kind: "bearer", value: apiToken });
  cleanup.unshift([`secret ${secret.id}`, () => platic.secrets.delete(secret.id)]);

  // 2. The tool. `auth: { type: "bearer" }` exposes the `auth.token` slot, bound here to the secret by id.
  const api = await platic.tools.apis.create({
    name: `order_status_${Date.now()}`,
    description: "Looks up an order by its number and returns its status and delivery date.",
    request: { method: "GET", url: apiUrl, params: [{ key: "number", value: "{{order}}" }], auth: { type: "bearer" } },
    variables: [{ name: "order", type: "string", description: "The order number the customer gives", required: true, mode: "ai" }],
    secrets: { "auth.token": secret.id },
  });
  cleanup.unshift([`tool ${api.id}`, () => platic.tools.apis.delete(api.id)]);
  console.log(`tool ${api.name}: ${api.nextStep}`);

  // 3. Build the request without sending it.
  const dry = await platic.tools.apis.test(api.id, { dryRun: true, input: { order: "1001" } });
  console.log(`dry run: ${dry.success ? "the request builds" : "the request does not build"}${dry.nextStep ? `; ${dry.nextStep}` : ""}`);

  if (realTest) {
    // 4. A real test that passes marks the definition verified, which enabling needs.
    const test = await platic.tools.apis.test(api.id, { input: { order: "1001" } });
    console.log(`real test: ${test.success ? "passed" : "failed"} (HTTP ${test.httpStatus ?? "none"})`);
    if (!test.success) throw new Error(test.nextStep ?? "the real test did not pass");

    // 5. Publish it to the workspace's catalog and give it to an agent.
    const { toolId } = await platic.tools.apis.enable(api.id);
    const agent = await platic.agents.create({ name: "Orders", instructions: "Look up orders with your tool before answering." });
    cleanup.unshift([`agent ${agent.id}`, () => platic.agents.delete(agent.id)]);
    await platic.agents.tools.connect(agent.id, toolId);
    cleanup.unshift([`tool ${toolId} on agent ${agent.id}`, () => platic.agents.tools.disconnect(agent.id, toolId)]);
    console.log(`agent ${agent.id} can now call ${api.name}`);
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
