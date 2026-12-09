import type { StepKey, StepStatus } from "@chengtou/contracts";
import { Badge } from "../../../components/Badge";
import { EmptyState } from "../../../components/EmptyState";
import { STEP_META } from "../../shared/labels";
import { StepFrame } from "./StepFrame";

const PLANNED: Record<
  StepKey,
  { description: string; content: string; milestone: string }
> = {
  import: { description: "", content: "", milestone: "M1-01" },
  analysis: { description: "", content: "", milestone: "M1-02" },
  outline: {
    description:
      "生成一级目录、映射评分项、细化二三级目录并审核，确认本次投标包含的章节。",
    content: "目录编辑器、评分覆盖统计与审核意见面板",
    milestone: "M1-03",
  },
  template: {
    description: "从招标原件抽取商务章节，扫描字段并分类。",
    content: "抽章结果、字段清单编辑与效果预览",
    milestone: "M2-01",
  },
  facts: {
    description:
      "统一全文口径的事实表：公司、人员、工期、设备、技术路线和服务承诺。",
    content: "分组事实表、来源标记与缺值策略",
    milestone: "M1-04",
  },
  writing: {
    description: "按目录编写技术正文和配图，或回填商务字段。",
    content: "章节编辑器、写作计划、候选对比与配图管理",
    milestone: "M1-05",
  },
  export: {
    description: "冻结快照、预检必填与待复核项，导出可编辑的 Word 文件。",
    content: "预检报告、导出记录与失败现场",
    milestone: "M1-07",
  },
};

export function StepPlaceholder({
  step,
  status,
}: {
  step: StepKey;
  status: StepStatus;
}) {
  const plan = PLANNED[step];
  const meta = STEP_META[step];
  return (
    <StepFrame step={step} status={status} description={plan.description}>
      <EmptyState
        icon={meta.icon}
        title={`「${meta.label}」界面尚未开放`}
        description={`这里将展示${plan.content}。`}
        actions={<Badge outline>计划于工作包 {plan.milestone} 实现</Badge>}
        className="h-full"
      />
    </StepFrame>
  );
}
