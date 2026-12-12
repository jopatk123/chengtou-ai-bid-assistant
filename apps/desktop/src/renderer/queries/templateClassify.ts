import type { RunTemplateClassifyResult } from "@chengtou/contracts";

/** 字段分类的状态与材料预览（M2-01-03）。 */
export const templateClassifyOptions = (projectId: string) => ({
  staleTime: 0,
  queryKey: ["template-classify", projectId] as const,
  queryFn: () => window.projects.readTemplateClassify(projectId),
});

export const templateClassifyMaterialOptions = (projectId: string) => ({
  staleTime: 0,
  queryKey: ["template-classify-material", projectId] as const,
  queryFn: () => window.projects.readTemplateClassifyMaterial(projectId),
});

/** 运行结果里除了 stored 都是没跑起来的原因，逐条给用户看得懂的话。 */
export const templateClassifyProblems: Record<
  Exclude<RunTemplateClassifyResult["status"], "stored">,
  string
> = {
  invalid_request: "请求参数不完整，请重新点击分类。",
  template_required: "还没有投标模版，请先导入商务底稿。",
  field_required: "还没有字段候选，请先扫描字段或换一份底稿。",
  input_changed: "字段或章节已变化，请重新分类。",
  already_running: "已有一个分类任务在运行，等它结束再试。",
  request_limit: "字段太多，超出单次调用上限；先重扫并减少字段后再试。",
  model_unavailable: "还没有配置文本模型，请先到设置里填写并测试连接。",
  settings_changed: "模型设置刚刚变过，请重新打开确认。",
};
