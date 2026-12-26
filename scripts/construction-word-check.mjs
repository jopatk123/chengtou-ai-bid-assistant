import { fileURLToPath, URL } from "node:url";
import { runnerImport } from "vite";

await runnerImport(
  fileURLToPath(new URL("./construction-word-check.ts", import.meta.url)),
  { configFile: false },
);
