import type { AnalysisRunVersion } from "@chengtou/contracts";
import type { WorkingCopy } from "@chengtou/contracts";
import { runAnalysis } from "./modules/analysis/analysis-results";
import {
  extractSourcedText,
  readSourcedText,
} from "./modules/analysis/sourced-text";
// 真实标书多用「投标文件」而不是「响应文件」，且分成组成、编制、格式、份数几节。
const labels = [
  "响应文件要求",
  "投标文件要求",
  "响应文件编制要求",
  "投标文件编制要求",
  "响应文件格式要求",
  "投标文件格式要求",
  "响应文件组成",
  "投标文件组成",
  "响应文件的组成",
  "投标文件的组成",
  "响应文件的编制",
  "投标文件的编制",
  "响应文件份数",
  "投标文件份数",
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
