import type { AnalysisRunVersion } from "@chengtou/contracts";
import type { WorkingCopy } from "@chengtou/contracts";
import { runAnalysis } from "../analysis/analysis-results";
import { extractSourcedText, readSourcedText } from "../analysis/sourced-text";

const labels = [
  "项目概述",
  "项目概况",
  "项目简介",
  "工程概况",
  "项目内容及需求",
];
export function extractProjectOverview(copy: WorkingCopy) {
  return extractSourcedText(copy, labels, "项目概述");
}
export function projectOverview(folder: string) {
  return readSourcedText(folder, "projectOverview");
}
export function runProjectOverview(
  folder: string,
  version: AnalysisRunVersion,
) {
  runAnalysis(folder, "projectOverview", version, extractProjectOverview);
}
