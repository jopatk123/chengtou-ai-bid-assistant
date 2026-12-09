import type {
  Chapter,
  ContentBlock,
  WritingOverview,
} from "../queries/writing";
import type { OutlineNode } from "../queries/viewModels";

const writer = (task: string, createdAt: string, materials: string[]) => ({
  taskName: task,
  model: "deepseek-flash",
  createdAt,
  materials,
});

const responseFlow: ContentBlock[] = [
  {
    kind: "p",
    text: "我方按故障影响范围将路灯故障分为三级：一级为主干道连续 3 盏以上或整条回路熄灯、箱变及配电箱故障；二级为次干道连续熄灯或单灯控制器批量离线；三级为单灯不亮、灯具损坏等一般故障。各级故障统一由 24 小时值班室受理并派单。",
  },
  {
    kind: "table",
    caption: "表 3-2 故障分级响应时限",
    head: ["故障等级", "响应", "到场", "修复"],
    rows: [
      ["一级", "接报后 30 分钟内", "2 小时内", "8 小时内"],
      ["二级", "接报后 30 分钟内", "4 小时内", "24 小时内"],
      ["三级", "接报后 30 分钟内", "当日", "24 小时内"],
    ],
  },
  {
    kind: "figure",
    assetId: "as-2",
    caption: "图 3-2 故障受理与处置流程",
    generation: "mermaid",
    size: "wide",
    status: "ready",
    prompt:
      "流程图：报修受理 → 值班室分级 → 派单 → 班组到场 → 处置 → 回访 → 归档；一级故障并行通知项目负责人。",
  },
  {
    kind: "list",
    ordered: true,
    items: [
      "值班室接报后在平台登记故障点位、等级和报修人，系统自动推送最近班组。",
      "班组到场后拍照回传，先恢复照明，再查明原因；需停电作业的按安全规程办理工作票。",
      "处置完成后由值班室回访确认，平台自动统计响应、到场和修复时长，纳入月度考核。",
    ],
  },
];

const responseFlowCandidate: ContentBlock[] = [
  {
    kind: "p",
    text: "根据补遗文件第 1 号，我方将故障响应时限调整为：接报后 20 分钟内响应，主干道 1.5 小时内到场处置，一般故障 12 小时内修复。",
  },
  {
    kind: "table",
    caption: "表 3-2 故障分级响应时限",
    head: ["故障等级", "响应", "到场", "修复"],
    rows: [
      ["一级", "接报后 20 分钟内", "1.5 小时内", "8 小时内"],
      ["二级", "接报后 20 分钟内", "3 小时内", "12 小时内"],
      ["三级", "接报后 20 分钟内", "当日", "12 小时内"],
    ],
  },
  ...responseFlow.slice(2),
];

const managementSystem: ContentBlock[] = [
  {
    kind: "p",
    text: "我方组建「项目部—运维班组—值班室」三级运维管理体系。项目负责人张伟全面负责合同履约，技术负责人林晓峰负责平台运维和技术方案审核，下设 4 个运维班组和 24 小时值班室。",
  },
  {
    kind: "figure",
    assetId: "as-1",
    caption: "图 2-1 运维管理组织架构",
    generation: "ai_image",
    size: "wide",
    status: "ready",
    prompt:
      "组织架构图，政企风格，蓝灰配色：项目负责人 → 技术负责人、安全负责人 → 4 个运维班组与值班室。",
  },
  {
    kind: "p",
    text: "项目部实行周例会和月度考核制度，运维记录全部在智慧照明平台留痕，采购人可随时调阅巡查、故障和整改台账。",
  },
];

const overview: ContentBlock[] = [
  {
    kind: "p",
    text: "本项目为福州市城区智慧路灯运维服务项目第一标段，服务范围为鼓楼区、台江区城区主次干道路灯设施，约 16,200 盏路灯及配套箱变、配电箱，服务期三年。",
  },
  {
    kind: "p",
    text: "服务内容包括日常巡查、维护保养、故障抢修、智慧照明平台运维和重大活动照明保障，考核以亮灯率和故障响应时限为核心指标。",
  },
];

const chapters: Chapter[] = [
  {
    nodeId: "n-3-2",
    words: 2240,
    blocks: responseFlow,
    staleReasons: [
      "事实「故障响应时限」已按补遗第 1 号变更（12/08 10:15），正文仍为旧口径。",
    ],
    candidate: {
      words: 2310,
      reason: "按新口径重写的结果与你 12/08 的手工修改冲突，已作为候选保留。",
      blocks: responseFlowCandidate,
      provenance: writer(
        "单节重写：3.2 故障响应与处置流程",
        "2026-12-08T11:02:00+08:00",
        [
          "评分项：巡查与故障处置",
          "事实：故障响应时限（v3）",
          "招标文件 · 块 139",
          "补遗第 1 号 · 块 9",
        ],
      ),
    },
    provenance: writer("批量写作：第 1–3 章", "2026-12-07T17:20:00+08:00", [
      "评分项：巡查与故障处置",
      "事实：故障响应时限（v2）",
      "招标文件 · 块 139",
    ]),
    savedAt: "2026-12-08T09:40:00+08:00",
    plan: {
      focus: [
        "故障分级标准与各级响应、到场、修复时限",
        "受理、派单、处置、回访的闭环流程",
        "平台留痕与考核统计",
      ],
      targetWords: 2200,
      knowledgeRefs: ["2025 仓山区路灯运维方案 §4.1 故障处置"],
      needsTable: true,
      figureFit: "high",
    },
    dependencies: [
      { kind: "score", label: "巡查与故障处置（12 分）", version: "v1" },
      {
        kind: "fact",
        label: "故障响应时限",
        version: "v2 → v3",
        changed: true,
      },
      { kind: "fact", label: "本地服务网点", version: "v1" },
      {
        kind: "knowledge",
        label: "2025 仓山区路灯运维方案 §4.1",
        version: "v1",
      },
    ],
    versions: [
      {
        id: "v-3",
        label: "手工编辑",
        at: "2026-12-08T09:40:00+08:00",
        words: 2240,
        current: true,
      },
      {
        id: "v-2",
        label: "AI 生成",
        at: "2026-12-07T17:20:00+08:00",
        words: 2190,
      },
    ],
  },
  {
    nodeId: "n-2-1",
    words: 3020,
    blocks: managementSystem,
    provenance: writer("批量写作：第 1–3 章", "2026-12-07T17:12:00+08:00", [
      "评分项：运维服务方案",
      "事实：项目负责人、技术负责人、运维班组配置",
    ]),
    savedAt: "2026-12-08T15:12:00+08:00",
    plan: {
      focus: ["三级运维管理体系", "岗位职责与人员分工", "例会与考核制度"],
      targetWords: 3000,
      knowledgeRefs: ["企业运维管理制度汇编 §2"],
      needsTable: false,
      figureFit: "high",
    },
    dependencies: [
      { kind: "score", label: "运维服务方案（15 分）", version: "v1" },
      { kind: "fact", label: "项目负责人", version: "v1" },
      { kind: "fact", label: "运维班组配置", version: "v1" },
    ],
    versions: [
      {
        id: "v-2",
        label: "手工编辑",
        at: "2026-12-08T15:12:00+08:00",
        words: 3020,
        current: true,
      },
      {
        id: "v-1",
        label: "AI 生成",
        at: "2026-12-07T17:12:00+08:00",
        words: 2960,
      },
    ],
  },
  {
    nodeId: "n-1-1",
    words: 1860,
    blocks: overview,
    provenance: writer("批量写作：第 1–3 章", "2026-12-07T17:05:00+08:00", [
      "解析项：项目概述",
      "事实：服务期",
    ]),
    savedAt: "2026-12-07T17:05:00+08:00",
    plan: {
      focus: ["项目范围与规模", "服务内容与考核指标"],
      targetWords: 1800,
      knowledgeRefs: [],
      needsTable: false,
      figureFit: "low",
    },
    dependencies: [
      { kind: "analysis", label: "项目概述", version: "v1" },
      { kind: "fact", label: "服务期", version: "v1" },
    ],
    versions: [
      {
        id: "v-1",
        label: "AI 生成",
        at: "2026-12-07T17:05:00+08:00",
        words: 1860,
        current: true,
      },
    ],
  },
  {
    nodeId: "n-4-2",
    words: 0,
    blocks: [],
    error: "模型请求超时（120 秒），已重试 2 次。上次成功版本：无。",
    plan: {
      focus: ["单灯数据监测指标", "能耗统计与异常分析", "月度能耗报告"],
      targetWords: 2000,
      knowledgeRefs: ["2025 仓山区路灯运维方案 §3.2"],
      needsTable: true,
      figureFit: "medium",
    },
    dependencies: [
      { kind: "score", label: "智慧照明平台运维（10 分）", version: "v1" },
      { kind: "fact", label: "智慧照明平台方案", version: "v1" },
    ],
    versions: [],
  },
];

/** 演示数据只给部分小节写了正文；其余已有字数的小节用占位段落示意。 */
function fallbackChapter(node: OutlineNode): Chapter {
  return {
    nodeId: node.id,
    words: node.words ?? 0,
    blocks: node.words
      ? [
          {
            kind: "p",
            text: `（演示正文）本节围绕「${node.title}」展开，结合招标文件要求和项目事实说明具体做法、组织保障与考核方式。`,
          },
        ]
      : [],
    dependencies: [],
    versions: [],
  };
}

export function chapterFor(node: OutlineNode): Chapter {
  return (
    chapters.find((item) => item.nodeId === node.id) ?? fallbackChapter(node)
  );
}

export const writingOverview: WritingOverview = {
  checkedAt: "2026-12-08T16:30:00+08:00",
  consistency: [
    {
      id: "ci-1",
      subject: "故障响应时限",
      detail:
        "3.2 仍写「接报后 30 分钟内响应」，项目事实已按补遗改为 20 分钟。",
      nodeIds: ["n-3-2"],
    },
    {
      id: "ci-2",
      subject: "运维班组人数",
      detail: "2.1 写「4 个运维班组，每组 6 人」，6.1 写「每组 5 人」。",
      nodeIds: ["n-2-1", "n-6-1"],
    },
    {
      id: "ci-3",
      subject: "持高压电工证人员",
      detail:
        "6.1 写 12 人，2.2 写「不少于 10 人」，口径不一致但不矛盾，建议统一。",
      nodeIds: ["n-6-1", "n-2-2"],
    },
  ],
  assets: [
    {
      id: "as-1",
      caption: "图 2-1 运维管理组织架构",
      nodeId: "n-2-1",
      generation: "ai_image",
      size: "wide",
      status: "ready",
      model: "doubao-seedream-5-0-flash",
    },
    {
      id: "as-2",
      caption: "图 3-2 故障受理与处置流程",
      nodeId: "n-3-2",
      generation: "mermaid",
      size: "wide",
      status: "ready",
    },
    {
      id: "as-3",
      caption: "图 1-2 路灯设施分布示意",
      nodeId: "n-1-2",
      generation: "ai_image",
      size: "panorama",
      status: "ready",
      model: "doubao-seedream-5-0-flash",
    },
    {
      id: "as-4",
      caption: "图 4-1 智慧照明平台架构",
      nodeId: "n-4-1",
      generation: "mermaid",
      size: "wide",
      status: "failed",
      error: "Mermaid 语法错误：第 6 行缺少箭头目标，已保留源码。",
    },
    {
      id: "as-5",
      caption: "图 2-2 维护保养作业现场",
      nodeId: "n-2-2",
      generation: "ai_image",
      size: "square",
      status: "pending",
      model: "doubao-seedream-5-0-flash",
    },
  ],
};
