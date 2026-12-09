import { parentPort, workerData } from "node:worker_threads";
import { importDocx } from "./project-sources";
void importDocx(workerData.folder, workerData.file).then((result) =>
  parentPort?.postMessage(result),
);
