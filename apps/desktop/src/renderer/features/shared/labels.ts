import { STEP_LABELS } from "@chengtou/contracts";
import type {
  FigureFit,
  FigureGeneration,
  FigureSize,
  StepKey,
  StepStatus,
  WorkMode,
} from "@chengtou/contracts";
import {
  BookOpenCheck,
  FileCode,
  FileImage,
  FileInput,
  FileOutput,
  FileStack,
  Image,
  ListTree,
  type LucideIcon,
  PenLine,
  ScanSearch,
  Workflow,
} from "lucide-react";
import type { Tone } from "../../components/Badge";
import type {
  DemoFactGroup,
  FactSource,
  MissingStrategy,
} from "../../queries/facts";
import type {
  AddendumChangeKind,
  AddendumDecision,
  AnalysisGroup,
  AnalysisState,
  ChapterAttribute,
  ContentMode,
  OutlineNodeStatus,
  TaskStatus,
  TodoKind,
} from "../../queries/viewModels";

export const MODE_DESCRIPTION: Record<WorkMode, string> = {
  full: "同时编制技术标和商务底稿，目前分别生成 Word 文件",
  technical: "只编制技术方案，导出时套用样式模板",
  business: "导入商务底稿，核对资信和商务响应并生成回填文件",
};

export const MODE_LABEL: Record<WorkMode, string> = {
  full: "完整投标",
  technical: "独立技术标",
  business: "独立商务标",
};

export const STEP_META: Record<
  StepKey,
  { label: string; short: string; icon: LucideIcon }
> = {
  import: { label: STEP_LABELS.import, short: "导入", icon: FileInput },
  analysis: { label: STEP_LABELS.analysis, short: "解析", icon: ScanSearch },
  outline: { label: STEP_LABELS.outline, short: "目录", icon: ListTree },
  template: { label: STEP_LABELS.template, short: "模版", icon: FileStack },
  facts: { label: STEP_LABELS.facts, short: "事实", icon: BookOpenCheck },
  writing: { label: STEP_LABELS.writing, short: "写作", icon: PenLine },
  export: { label: STEP_LABELS.export, short: "导出", icon: FileOutput },
};

export const STEP_STATUS_META: Record<
  StepStatus,
  { label: string; tone: Tone }
> = {
  not_started: { label: "未开始", tone: "neutral" },
  in_progress: { label: "进行中", tone: "running" },
  awaiting_confirmation: { label: "待确认", tone: "pending" },
  completed: { label: "已完成", tone: "done" },
  stale: { label: "待复核", tone: "stale" },
};

export const NODE_STATUS_META: Record<
  OutlineNodeStatus,
  { label: string; tone: Tone }
> = {
  not_started: { label: "未开始", tone: "neutral" },
  draft: { label: "草稿", tone: "running" },
  edited: { label: "已编辑", tone: "done" },
  stale: { label: "待复核", tone: "stale" },
  failed: { label: "失败", tone: "failed" },
};

export const CONTENT_MODE_LABEL: Record<ContentMode, string> = {
  ai: "AI 写作",
  template: "模版填写",
  rule: "规则和页码",
  toc: "目录页",
  manual: "人工填写",
  other: "其他",
};

export const CHAPTER_ATTRIBUTE_LABEL: Record<ChapterAttribute, string> = {
  general: "通用",
  business: "商务资信",
  technical: "技术",
  pricing: "报价",
  performance: "业绩",
  toc: "目录",
  other: "其他",
};

export const ANALYSIS_GROUP_LABEL: Record<AnalysisGroup, string> = {
  project: "项目基本情况",
  time: "时间与保证金",
  qualification: "资格与响应",
  scoring: "评分",
  delivery: "交付与技术",
  contract: "开标与合同",
};

export const ANALYSIS_STATE_META: Record<
  AnalysisState,
  { label: string; tone: Tone }
> = {
  found: { label: "已找到", tone: "done" },
  not_mentioned: { label: "未提及", tone: "neutral" },
  not_applicable: { label: "不适用", tone: "neutral" },
  failed: { label: "执行失败", tone: "failed" },
  not_run: { label: "未执行", tone: "neutral" },
};

export const ADDENDUM_DECISION_META: Record<
  AddendumDecision,
  { label: string; tone: Tone }
> = {
  adopt_revised: { label: "以补遗为准", tone: "done" },
  keep_original: { label: "保留原文", tone: "neutral" },
  pending: { label: "待确认", tone: "pending" },
};

export const ADDENDUM_KIND_LABEL: Record<AddendumChangeKind, string> = {
  modify: "修改",
  add: "补充",
  repeal: "废止",
};

export const TASK_STATUS_META: Record<
  TaskStatus,
  { label: string; tone: Tone }
> = {
  running: { label: "运行中", tone: "running" },
  queued: { label: "排队中", tone: "neutral" },
  paused: { label: "已暂停", tone: "stale" },
  failed: { label: "失败", tone: "failed" },
  succeeded: { label: "已完成", tone: "done" },
  cancelled: { label: "已取消", tone: "neutral" },
};

export const TODO_KIND_META: Record<TodoKind, { label: string; tone: Tone }> = {
  confirm: { label: "待确认", tone: "pending" },
  stale: { label: "待复核", tone: "stale" },
  missing: { label: "缺必填", tone: "failed" },
  uncertain: { label: "无法确定", tone: "stale" },
  failed: { label: "失败任务", tone: "failed" },
};

export const FACT_GROUP_LABEL: Record<DemoFactGroup, string> = {
  company: "公司信息",
  people: "人员配置",
  schedule: "工期与时限",
  equipment: "设备与物资",
  technology: "技术路线",
  commitment: "服务承诺",
};

export const FACT_SOURCE_META: Record<
  FactSource,
  { label: string; tone: Tone }
> = {
  credential: { label: "资信库", tone: "done" },
  tender: { label: "招标文件", tone: "running" },
  knowledge: { label: "知识库", tone: "pending" },
  user: { label: "用户填写", tone: "neutral" },
  ai: { label: "AI 补全", tone: "stale" },
};

export const MISSING_STRATEGY_META: Record<
  MissingStrategy,
  { label: string; description: string }
> = {
  fabricate: {
    label: "合理补全",
    description: "生成待确认的示例值并标明补全来源，适合内部草稿",
  },
  omit: {
    label: "笼统承诺",
    description: "保留事项，不写具体人名、时间和证书号",
  },
  placeholder: {
    label: "留占位",
    description: "缺值处写【待填写】，由用户补齐",
  },
};

export const NOT_AVAILABLE = "该功能尚未开放";

/** 未实现操作的置灰说明，指明计划实现它的工作包（实施路线图 §4.2）。 */
export const notYet = (workPackage: string) =>
  `该功能尚未开放（工作包 ${workPackage}）`;

export const GENERATION_META: Record<
  FigureGeneration,
  { label: string; icon: LucideIcon }
> = {
  ai_image: { label: "AI 图片", icon: Image },
  mermaid: { label: "Mermaid", icon: Workflow },
  html_image: { label: "HTML 信息图", icon: FileCode },
  original: { label: "原方案图片", icon: FileImage },
};

export const SIZE_LABEL: Record<FigureSize, string> = {
  square: "方图",
  wide: "横图",
  tall: "竖图",
  panorama: "通栏",
};

export const FIT_LABEL: Record<FigureFit, string> = {
  contain: "完整显示",
  cover: "铺满裁切",
};
