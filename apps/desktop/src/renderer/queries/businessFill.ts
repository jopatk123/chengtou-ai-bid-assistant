import type { RunBusinessFillResult } from "@chengtou/contracts";

export const businessFillOptions = (projectId: string) => ({
  staleTime: 0,
  queryKey: ["business-fill", projectId] as const,
  queryFn: () => window.projects.readBusinessFill(projectId),
});

export const businessFillMaterialOptions = (projectId: string) => ({
  staleTime: 0,
  queryKey: ["business-fill-material", projectId] as const,
  queryFn: () => window.projects.readBusinessFillMaterial(projectId),
});

/** 运行结果里除了 stored 都是没跑起来的原因，逐条给用户看得懂的话。 */
export const businessFillProblems: Record<
  Exclude<RunBusinessFillResult["status"], "stored">,
  string
> = {
  invalid_request: "请求参数不完整，请重新点击回填。",
  template_required: "还没有投标模板，请先导入商务底稿。",
  template_unconfirmed: "请先确认字段清单，再开始回填。",
  field_required: "没有需要 AI 出候选的字段：权威数据已定完，或字段清单为空。",
  input_changed: "字段或权威数据已变化，请重新回填。",
  already_running: "已有一个回填任务在运行，等它结束再试。",
  request_limit: "材料超出单次调用上限，请先精简字段或权威条目。",
  model_unavailable: "还没有配置文本模型，请先到设置里填写并测试连接。",
  settings_changed: "模型设置刚刚变过，请重新打开确认。",
};
