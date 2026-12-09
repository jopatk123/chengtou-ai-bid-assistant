import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  projects: [
    {
      name: "production",
      testMatch: "desktop.spec.ts",
      outputDir: "test-results/e2e/production",
    },
    {
      name: "demo",
      testMatch: "demo.spec.ts",
      outputDir: "test-results/e2e/demo",
    },
  ],
});
