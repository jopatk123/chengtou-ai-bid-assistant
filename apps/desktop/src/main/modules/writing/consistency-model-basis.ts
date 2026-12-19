import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  ConsistencyIssue,
  ConsistencyLedgerEntry,
} from "@chengtou/contracts";
import {
  promptId,
  system,
} from "../../../../../../packages/prompts/src/writing.consistency/v1";
import { containsLabeledSensitiveText } from "../../infra/privacy/labeled-sensitive";
import {
  readConsistencyScopeFromDatabase,
  type ConsistencyScope,
} from "./consistency-ledger";
import { collectConsistencyIssues } from "./consistency-issues";

/** 材料里的章节别名；真实章节编号只留在本机。 */
export type ConsistencyModelSection = {
  alias: string;
  chapterId: string;
  number: string;
  title: string;
  paragraphs: string[];
};

export type ConsistencyModelBasis =
  | { status: "outline_required" | "no_sections" }
  | {
      status: "ready";
      /** 覆盖台账、参与核对的正文和提示词版本；结果只在指纹一致时有效。 */
      basisKey: string;
      /** 发送给模型的材料原文；指纹即由它派生，读取与发送不会各算一份。 */
      materialJson: string;
      excludedSensitive: number;
      sections: ConsistencyModelSection[];
      /** 材料里的台账，按主体名索引。 */
      ledger: Map<string, ConsistencyLedgerEntry>;
      /** 程序按同一材料已核对出的冲突，用于去掉模型重复报告的条目。 */
      programIssues: ConsistencyIssue[];
    };

/**
 * 逐条剔除标注了证件号、联系方式或财务值的台账条目和正文段落，并记下被排除的条数；
 * 被剔除的内容不进入材料，程序核对仍按完整正文进行。
 */
export function buildConsistencyModelMaterial(scope: ConsistencyScope) {
  let excludedSensitive = 0;
  const allowed = (text: string) => {
    if (!containsLabeledSensitiveText(text)) return true;
    excludedSensitive += 1;
    return false;
  };
  const ledger = scope.ledger.filter(({ subject, expected }) =>
    allowed(`${subject}：${expected}`),
  );
  const sections = scope.sections.flatMap((section, index) => {
    const paragraphs = section.paragraphs.filter(allowed);
    if (!paragraphs.length) return [];
    return [
      {
        alias: `chapter-${index + 1}`,
        chapterId: section.chapterId,
        number: section.number,
        title: section.title,
        paragraphs,
      },
    ];
  });
  const materialJson = JSON.stringify({
    ledger: ledger.map(({ subject, expected }) => ({ subject, expected })),
    sections: sections.map(({ alias, number, title, paragraphs }) => ({
      id: alias,
      number,
      title,
      paragraphs,
    })),
  });
  return { materialJson, excludedSensitive, ledger, sections };
}

/** 模型核对依据：台账与参与核对的正文，与程序核对同一范围。 */
export function readConsistencyModelBasis(
  db: DatabaseSync,
): ConsistencyModelBasis {
  const scope = readConsistencyScopeFromDatabase(db);
  if (!scope) return { status: "outline_required" };
  const { materialJson, excludedSensitive, ledger, sections } =
    buildConsistencyModelMaterial(scope);
  if (!sections.length) return { status: "no_sections" };
  return {
    status: "ready",
    basisKey: createHash("sha256")
      .update(
        JSON.stringify([
          "writing-consistency:v1",
          promptId,
          system,
          materialJson,
        ]),
      )
      .digest("hex"),
    materialJson,
    excludedSensitive,
    sections,
    ledger: new Map(ledger.map((entry) => [entry.subject, entry] as const)),
    programIssues: collectConsistencyIssues(scope.sections, scope.ledger),
  };
}
