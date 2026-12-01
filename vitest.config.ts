import { defineConfig } from "vitest/config";

/**
 * Unit and contract tests: no network, only local servers on 127.0.0.1.
 *
 * `npm run test:coverage` measures src/ (the published code; src/generated is written from the OpenAPI documents and
 * holds types and tables) and fails below the thresholds. They sit just under what the suite reaches today: raise
 * them when coverage rises, never lower them to make a change pass.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["test/unit/**/*.test.ts", "test/contract/**/*.test.ts"],
    testTimeout: 30_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/generated/**"],
      reporter: ["text-summary", "text", "lcov"],
      reportsDirectory: "coverage",
      thresholds: { statements: 97, branches: 95, functions: 98, lines: 98 },
    },
  },
});
