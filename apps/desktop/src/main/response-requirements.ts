import type { AnalysisRunVersion } from "@chengtou/contracts";
import type { WorkingCopy } from "@chengtou/contracts";
import { runAnalysis } from "./analysis-results";
import { extractSourcedText, readSourcedText } from "./sourced-text";
const labels = [
  "响应文件要求",
  "投标文件要求",
  "响应文件编制要求",
  "投标文件编制要求",
  "响应文件格式要求",
  "投标文件格式要求",
] as const;
const itemKey = "responseFileRequirements";

export function extractResponseRequirements(copy: WorkingCopy) {
  return extractSourcedText(copy, labels, "响应文件要求");
}
export function responseRequirements(folder: string) {
  return readSourcedText(folder, itemKey);
}
export function runResponseRequirements(
  folder: string,
  version: AnalysisRunVersion,
) {
  runAnalysis(folder, itemKey, version, extractResponseRequirements);
}
