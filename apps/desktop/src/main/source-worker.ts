import { parentPort, workerData } from "node:worker_threads";
import { importDocx } from "./project-sources";
import { convertDocx } from "./source-conversion";

async function run() {
  if (workerData.action === "convert") {
    await convertDocx(workerData.folder, workerData.sourceId);
    return;
  }
  const { sourceId, result } = await importDocx(
    workerData.folder,
    workerData.file,
  );
  if (result === "imported") await convertDocx(workerData.folder, sourceId);
  return result;
}
void run().then((result) => parentPort?.postMessage(result));
