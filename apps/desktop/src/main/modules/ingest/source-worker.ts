import { parentPort, workerData } from "node:worker_threads";
import { importSource } from "./project-sources";
import { convertSource } from "./source-conversion";

async function run() {
  if (workerData.action === "convert") {
    await convertSource(workerData.folder, workerData.sourceId);
    return;
  }
  const { sourceId, result } = await importSource(
    workerData.folder,
    workerData.file,
  );
  if (result === "imported") await convertSource(workerData.folder, sourceId);
  return result;
}
void run().then((result) => parentPort?.postMessage(result));
