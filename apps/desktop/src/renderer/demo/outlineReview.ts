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
      severity: "warning",
      message:
        "「4 智慧照明平台运维」只有 2 个小节，低于按目标字数估算的 3 个。",
      nodeId: "n-4",
      state: "open",
    },
    {
      id: "r-2",
      checker: "ai",
      severity: "suggestion",
      message:
        "「3.3 故障处置技术措施」与「3.2 故障响应与处置流程」内容相近，评委可能视为重复。",
      nodeId: "n-3-3",
      proposal:
        "改名为「3.3 典型故障诊断与修复工艺」，侧重灯具、线缆和控制器的技术做法。",
      state: "open",
    },
    {
      id: "r-3",
      checker: "ai",
      severity: "suggestion",
      message: "评分标准提到「节能改造建议」，目录中没有对应小节。",
      nodeId: "n-4",
      proposal:
        "在第 4 章末尾新增「4.3 节能改造与能耗优化建议」，目标 1,800 字。",
      state: "open",
    },
    {
      id: "r-4",
      checker: "program",
      severity: "error",
      message:
        "「2.3 亮灯率保障措施」引用的事实已变更，确认目录不受影响后再继续写作。",
      nodeId: "n-2-3",
      state: "open",
    },
    {
      id: "r-5",
      checker: "ai",
      severity: "suggestion",
      message:
        "建议把「6 人员配置与组织架构」移到第 2 章之前，与评分表顺序一致。",
      nodeId: "n-6",
      state: "ignored",
      ignoreReason: "招标文件投标格式规定了章节顺序，不调整。",
    },
    {
      id: "r-6",
      checker: "program",
      severity: "warning",
      message: "「1.2 路灯设施现状分析」目标字数 2,400，超过同章平均值 30%。",
      nodeId: "n-1-2",
      state: "adopted",
    },
  ],
};
