import { fileURLToPath, URL } from "node:url";
import { runnerImport } from "vite";

await runnerImport(
  fileURLToPath(new URL("./phase-0-text.ts", import.meta.url)),
  {
    configFile: false,
  },
);
