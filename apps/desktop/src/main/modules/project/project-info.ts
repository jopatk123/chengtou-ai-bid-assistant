import type { AnalysisRunVersion } from "@chengtou/contracts";
import { labeledFields } from "../facts/labeled-fields";
import { readAnalysis, runAnalysis } from "../analysis/analysis-results";
import {
  projectInfoLabels,
  type InfoLabel,
  type InfoField,
  type ProjectInfoState,
  type WorkingCopy,
  type SourceBlock,
} from "@chengtou/contracts";

type FieldResponse = {
  label: InfoLabel;
  value: string;
  fileId: string;
  generation: number;
  ordinal: number;
};

const projectInfoAliases: Record<string, InfoLabel> = {
  招标编号: "项目编号",
  招标项目编号: "项目编号",
};

export function blockFields(
  block: SourceBlock,
): { label: InfoLabel; value: string }[] {
  return labeledFields(block, [
    ...projectInfoLabels,
    ...Object.keys(projectInfoAliases),
  ]).map(({ label, value }) => ({
    label: projectInfoAliases[label] ?? (label as InfoLabel),
    value,
  }));
}

function explicitFields(copy: WorkingCopy): FieldResponse[] {
  return copy.files.flatMap((file) =>
    file.blocks.flatMap((block) =>
      blockFields(block).map((field) => ({
        ...field,
        fileId: file.id,
        generation: file.generation,
        ordinal: block.ordinal,
      })),
    ),
  );
}

function validateFields(copy: WorkingCopy, response: unknown): InfoField[] {
  if (!Array.isArray(response)) throw new Error("解析响应格式无效");
  if (!response.length)
    throw new Error(
      "未提取到明确标注的项目名称、项目编号、采购方式或预算金额，请核对原文。",
    );
  return response.map((item) => {
    const file = copy.files.find(
      (source) =>
        source.id === item?.fileId && source.generation === item?.generation,
    );
    const block = file?.blocks.find((block) => block.ordinal === item.ordinal);
    if (
      !file ||
      !block ||
      !projectInfoLabels.includes(item.label) ||
      typeof item.value !== "string" ||
      !item.value.trim() ||
      !blockFields(block).some(
        (field) => field.label === item.label && field.value === item.value,
      )
    )
      throw new Error("解析结果与锁定范围内的原文不符，请核对出处后重试。");
    return {
      label: item.label,
      value: item.value,
      source: {
        fileId: file.id,
        generation: file.generation,
        ordinal: block.ordinal,
        label: `${file.name} · 第 ${file.generation} 代 · 块 ${block.ordinal}`,
        block,
      },
    };
  });
}

export function projectInfo(folder: string): ProjectInfoState {
  const { lockedVersion, result } = readAnalysis<InfoField[]>(
    folder,
    "projectInfo",
  );
  return {
    lockedVersion,
    result: result && {
      version: result.version,
      scopeVersion: result.scopeVersion,
      manual: result.manual,
      userEdited: result.userEdited,
      error: result.error,
      fields: result.payload ?? [],
    },
  };
}
export function runProjectInfo(
  folder: string,
  expectedVersion: AnalysisRunVersion,
  extract: (copy: WorkingCopy) => unknown = explicitFields,
) {
  runAnalysis(folder, "projectInfo", expectedVersion, (copy) =>
    validateFields(copy, extract(copy)),
  );
}
