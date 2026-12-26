import { fileURLToPath, URL } from "node:url";
import { runnerImport } from "vite";

await runnerImport(fileURLToPath(new URL("./wuli-flow.ts", import.meta.url)), {
  configFile: false,
});
