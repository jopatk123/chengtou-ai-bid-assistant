/** 五里高新园第八章合册正文核对：从「致：招标人」起算投标函，避免目录条目截断。 */

export const VOLUME_FACTS = {
  bidNo: "晋建施招20260922030",
  purchaser: "晋江永佳置业有限公司",
  manager: "黄启铭",
  total: 209_860_000,
  duration: 768,
} as const;

export function volumeInspection(xml: string) {
  const letter = xml.slice(
    xml.indexOf(`致：${VOLUME_FACTS.purchaser}`),
    xml.lastIndexOf("二、投标函附录"),
  );
  return {
    purchaser: xml.includes(VOLUME_FACTS.purchaser),
    bidNo: xml.includes(VOLUME_FACTS.bidNo),
    totalInLetter: letter.includes(String(VOLUME_FACTS.total)),
    durationInLetter: letter.includes(String(VOLUME_FACTS.duration)),
    managerInLetter: letter.includes(VOLUME_FACTS.manager),
    blankInLetter: letter.includes("＿") || /_{4,}/.test(letter),
    parts: xml.includes("分部分项工程"),
    staffTable: xml.includes("拟派项目管理机构") && xml.includes("施工员"),
    drawings: (xml.match(/<w:drawing/g) ?? []).length,
    org: xml.includes("施工组织设计"),
  };
}
