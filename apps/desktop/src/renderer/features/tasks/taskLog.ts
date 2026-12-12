import type { SectionBatchItem } from "@chengtou/contracts";
import { sectionBatchItemMeta } from "../../queries/sectionBatch";
import { sectionBlockerMessages } from "../../queries/sectionBlockers";
import { modelFailureMessage } from "../../queries/textModel";
import type { TaskLogEntry, TaskRecord } from "../../queries/tasks";
import { TASK_STATUS_META } from "../shared/labels";

export const TASK_LOG_LEVEL_LABEL: Record<TaskLogEntry["level"], string> = {
  info: "信息",
  warn: "警告",
  error: "错误",
};

const stamp = (iso: string) =>
  new Date(iso).toLocaleString("zh-CN", { hour12: false });

function itemLine(item: SectionBatchItem): string {
  const parts = [
    `${item.number} ${item.title}`.trim(),
    sectionBatchItemMeta[item.status].label,
  ];
  if (item.attempts > 1) parts.push(`第 ${item.attempts} 次`);
  if (item.reason) parts.push(sectionBlockerMessages[item.reason]);
  if (item.failure) parts.push(modelFailureMessage(item.failure));
  return `  ${parts.join(" · ")}`;
}

function taskLines(
  task: TaskRecord,
  items: SectionBatchItem[] | undefined,
): string[] {
  const { batchTask: batch } = task;
  // 章节只有按小节发起的模型请求才有；耗时和用量在图片生成记录里同样有。
  const run = task.modelTask ?? task.lengthTask ?? task.imageTask;
  const lines = [
    `项目：${task.projectName}`,
    `对象：${task.detail}`,
    ...(run && "chapterId" in run ? [`章节：${run.chapterId}`] : []),
    `阶段：${task.stage ?? "—"}`,
    `开始：${stamp(task.startedAt)}`,
    ...(task.finishedAt ? [`结束：${stamp(task.finishedAt)}`] : []),
    `AI 调用：${task.aiCalls} 次`,
    ...(run?.elapsedMs !== undefined ? [`耗时：${run.elapsedMs} 毫秒`] : []),
    ...(run?.inputTokens !== undefined && run.outputTokens !== undefined
      ? [
          `用量：输入 ${run.inputTokens} tokens，输出 ${run.outputTokens} tokens`,
        ]
      : []),
  ];
  if (batch) {
    lines.push("小节：");
    if (!items) lines.push("  明细读取失败，未包含小节状态。");
    else if (items.length === 0) lines.push("  该批量没有小节记录。");
    else lines.push(...items.map(itemLine));
  }
  lines.push("日志：");
  lines.push(
    ...task.logs.map(
      (entry) =>
        `  ${stamp(entry.at)} ${TASK_LOG_LEVEL_LABEL[entry.level]} ${entry.message}`,
    ),
  );
  return lines;
}

/** 按任务、阶段、对象拼装可导出的日志文本（FR-TSK-05）。 */
export function buildTaskLogText({
  tasks,
  batchItems,
  exportedAt,
}: {
  tasks: TaskRecord[];
  /** 按任务编号索引的批量小节明细；读取失败的任务不在其中。 */
  batchItems: Map<string, SectionBatchItem[]>;
  exportedAt: string;
}): string {
  const blocks = tasks.map((task, index) =>
    [
      `[${index + 1}/${tasks.length}] ${task.name} · ${TASK_STATUS_META[task.status].label}`,
      ...taskLines(task, batchItems.get(task.id)),
    ].join("\n"),
  );
  return [
    "任务日志",
    `导出时间：${stamp(exportedAt)}`,
    `任务数：${tasks.length}`,
    ...blocks,
  ].join("\n\n");
}
