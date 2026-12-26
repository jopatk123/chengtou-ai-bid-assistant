import { fileURLToPath, URL } from "node:url";
import { runnerImport } from "vite";

await runnerImport(
  fileURLToPath(new URL("./wuli-chapter8-volume.ts", import.meta.url)),
  { configFile: false },
);
