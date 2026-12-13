import { fileURLToPath, URL } from "node:url";
import { runnerImport } from "vite";

await runnerImport(
  fileURLToPath(new URL("./product-smoke-s1.ts", import.meta.url)),
  {
    configFile: false,
  },
);
