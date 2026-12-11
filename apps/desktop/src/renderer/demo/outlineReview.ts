import type { OutlineReview } from "../queries/outline";

export const outlineReview: OutlineReview = {
  targetWords: 33_000,
  reviewedAt: "2026-12-07T15:02:00+08:00",
  provenance: {
    taskName: "目录审核",
    model: "deepseek-flash",
    createdAt: "2026-12-07T15:02:00+08:00",
    materials: ["当前目录树", "技术评分要求", "投标文件格式"],
  },
  confirmation: {
    confirmedAt: "2026-12-07T15:20:00+08:00",
    includedCount: 8,
    chapterCount: 9,
    coveredScores: 6,
    technicalScores: 6,
  },
  items: [
    {
      id: "r-1",
      checker: "program",
      severity: "suggestion",
      code: "chapter_without_sections",
      message: "「8 技术偏离表」没有二三级小节，正文将按整章写作。",
      proposal: "在「二三级目录」中为本章补充写作小节，或确认按整章写作。",
      nodeId: "n-8",
      number: "8",
      title: "技术偏离表",
      disposition: "open",
    },
    {
      id: "r-2",
      checker: "ai",
      severity: "suggestion",
      code: "ai_near_duplicate",
      message:
        "「3.3 故障处置技术措施」与「3.2 故障响应与处置流程」内容相近，评委可能视为重复。",
      proposal:
        "改名为「3.3 典型故障诊断与修复工艺」，侧重灯具、线缆和控制器的技术做法。",
      nodeId: "n-3-3",
      number: "3.3",
      title: "故障处置技术措施",
      disposition: "open",
    },
    {
      id: "r-3",
      checker: "ai",
      severity: "suggestion",
      code: "ai_structure",
      message: "评分标准提到「节能改造建议」，目录中没有对应小节。",
      proposal:
        "在第 4 章末尾新增「4.3 节能改造与能耗优化建议」，目标 1,800 字。",
      nodeId: "n-4",
      number: "4",
      title: "智慧照明平台运维",
      disposition: "open",
    },
    {
      id: "r-4",
      checker: "ai",
      severity: "suggestion",
      code: "ai_structure",
      message:
        "建议把「6 人员配置与组织架构」移到第 2 章之前，与评分表顺序一致。",
      nodeId: "n-6",
      number: "6",
      title: "人员配置与组织架构",
      disposition: "ignored",
      ignoreReason: "招标文件投标格式规定了章节顺序，不调整。",
      handledAt: "2026-12-07T15:12:00+08:00",
    },
  ],
};
