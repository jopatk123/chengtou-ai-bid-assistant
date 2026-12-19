import { fileURLToPath, URL } from "node:url";
import { runnerImport } from "vite";

await runnerImport(
  fileURLToPath(new URL("./probe-section-model.ts", import.meta.url)),
  {
    configFile: false,
  },
);
