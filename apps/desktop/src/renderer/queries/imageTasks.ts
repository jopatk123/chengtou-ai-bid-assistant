import {
  imageGenerationMessage,
  type AssetImageTask,
  type AssetImageRunSummary,
  type RegenerateAssetResult,
} from "@chengtou/contracts";
import { runStatusMap } from "./modelTasks";
import type { TaskRecord } from "./tasks";
import type { AiCallItem } from "./viewModels";

function outcome(task: AssetImageRunSummary): string {
  if (task.output) {
    const { width, height, format, sizeBytes } = task.output;
    return `已生成 ${width}×${height} 的 ${format.toUpperCase()}（${sizeBytes} 字节）。`;
  }
  if (task.failure) return imageGenerationMessage(task.failure);
  if (task.status === "cancelled") return "已取消。";
  if (task.status === "interrupted") return "应用退出时请求未完成，已中断。";
  if (task.status === "input_changed")
    return "生成期间配图记录已变化，结果未采用。";
  return "正在生成。";
}

export function toImageTaskRecord(task: AssetImageTask): TaskRecord {
  const { id, projectId, projectName, startedAt, finishedAt } = task;
  const status = runStatusMap[task.status];
  return {
    id: projectId + ":" + id,
    projectId,
    projectName,
    name: "AI 图片生成",
    stage: task.model,
    detail: task.prompt,
    status,
    startedAt,
    finishedAt,
    aiCalls: 1,
    logs: [
      {
        at: startedAt,
        level: "info",
        message: `已登记生图请求：${task.size}。`,
      },
      ...(finishedAt
        ? [
            {
              at: finishedAt,
              level:
                status === "failed" ? ("warn" as const) : ("info" as const),
              message: outcome(task),
            },
          ]
        : []),
    ],
    imageTask: task,
  };
}

export function toImageAiCall(task: AssetImageTask): AiCallItem[] {
  if (task.elapsedMs === undefined) return [];
  return [
    {
      id: task.id,
      taskName: task.prompt,
      model: task.model,
      inputTokens: task.inputTokens,
      outputTokens: task.outputTokens,
      durationMs: task.elapsedMs,
      at: task.startedAt,
      ok: task.status === "completed",
      label:
        task.status === "input_changed"
          ? "待复核"
          : task.status === "cancelled"
            ? "已取消"
            : undefined,
    },
  ];
}

const imageProblems: Record<
  Exclude<RegenerateAssetResult, { status: "stored" }>["status"],
  string
> = {
  already_running: "这张图正在排队或生成中。",
  invalid_request: "请求无效，请刷新后重试。",
  input_changed: "图片或尺寸已变化，请重新核对。",
  model_unavailable: "请先在设置中保存图像模型。",
  settings_changed: "模型配置已变化，请重新核对。",
  sensitive_material: "提示词含敏感字段或当前凭据，请编辑正文后再生成。",
  not_found: "资源已删除。",
  unsupported: "当前配图不支持 AI 生成。",
  cancelled: "已取消排队。",
};

export function imageResultMessage(result: RegenerateAssetResult) {
  return result.status === "stored"
    ? outcome(result.run)
    : imageProblems[result.status];
}
