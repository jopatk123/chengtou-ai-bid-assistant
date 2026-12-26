/** 招标文件业态：政府采购服务标与房屋建筑施工标走不同回填和预检。 */
export const TENDER_KINDS = ["service", "construction"] as const;
export type TenderKind = (typeof TENDER_KINDS)[number];

const CONSTRUCTION_SIGNALS: [RegExp, number][] = [
  [/标准施工招标文件/, 4],
  [/房屋建筑和市政基础设施工程/, 3],
  [/建筑工程施工总承包/, 3],
  [/第[七八]章投标文件格式/, 2],
  [/已标价工程量清单/, 2],
  [/项目管理机构/, 1],
  [/投标函附录/, 1],
  [/综合评估法B类/, 1],
];

const SERVICE_SIGNALS: [RegExp, number][] = [
  [/采购包\d+[:：]/, 4],
  [/品目号/, 2],
  [/技术和服务要求/, 2],
  [/商务条件响应表/, 2],
  [/中小企业声明函（工程、服务）/, 1],
];

/**
 * 根据招标原文判断标种。
 * 两侧都无信号时沿用服务标，兼容既有福州样本；
 * 施工信号不低于服务信号时走施工标，避免施工 PDF 后部条款被截掉或平局误判。
 */
export function detectTenderKind(texts: readonly string[]): TenderKind {
  const compact = texts.join("\n").replace(/\s/g, "");
  const score = (signals: [RegExp, number][]) =>
    signals.reduce(
      (sum, [pattern, weight]) => sum + (pattern.test(compact) ? weight : 0),
      0,
    );
  const construction = score(CONSTRUCTION_SIGNALS);
  const service = score(SERVICE_SIGNALS);
  if (construction === 0 && service === 0) return "service";
  return construction >= service ? "construction" : "service";
}

export function periodNoun(kind: TenderKind): string {
  return kind === "construction" ? "工期" : "服务期限";
}

export function periodStatement(kind: TenderKind, value: string): string {
  return `本项目${periodNoun(kind)}：${value}`;
}

export function periodGateMessage(kind: TenderKind): string {
  return `请先确认当前${periodNoun(kind)}。`;
}

/** 一致性台账内部仍用「服务期限」作主体名，展示时按标种换成工期。 */
export function periodSubjectLabel(kind: TenderKind, subject: string): string {
  return subject === "服务期限" ? periodNoun(kind) : subject;
}

/** 施工第八章已覆盖的资格审查类章节，不拦定稿、也不注入施工组织设计。 */
export function constructionCredentialChapter(title: string) {
  return /近年完成|投标人基本情况|拟派项目管理机构|中小企业声明|资格审查资料/.test(
    title,
  );
}
