import { describe, expect, it } from "vitest";
import type {
  SectionBatchItem,
  SectionBatchTask,
  SectionModelTask,
} from "@chengtou/contracts";
import { buildTaskLogText } from "../../../apps/desktop/src/renderer/features/tasks/taskLog";
import type { TaskRecord } from "../../../apps/desktop/src/renderer/queries/tasks";

const startedAt = "2026-12-11T01:59:01.000Z";
const finishedAt = "2026-12-11T02:00:00.000Z";

const modelTask: SectionModelTask = {
  id: "run-1",
  status: "failed",
  startedAt,
  finishedAt,
  model: "gpt-test",
  elapsedMs: 1234,
  inputTokens: 100,
  outputTokens: 200,
  failure: { phase: "output", reason: "markup", line: 12 },
  chapterId: "ch-1",
  chapterTitle: "技术方案",
  projectId: "p-1",
  projectName: "测试项目",
};

const modelRecord: TaskRecord = {
  id: "p-1:run-1",
  projectId: "p-1",
  projectName: "测试项目",
  name: "单节模型写作",
  stage: "gpt-test",
  detail: "技术方案",
  status: "failed",
  startedAt,
  finishedAt,
  aiCalls: 1,
  logs: [
    { at: startedAt, level: "info", message: "已登记单节模型请求。" },
    {
      at: finishedAt,
      level: "warn",
      message: "候选第 12 行格式无效。可重新生成。",
    },
  ],
  modelTask,
};

const batchTask: SectionBatchTask = {
  id: "b-1",
  projectId: "p-1",
  projectName: "测试项目",
  status: "interrupted",
  concurrency: 2,
  model: "gpt-test",
  createdAt: startedAt,
  updatedAt: finishedAt,
  total: 3,
  finished: 1,
  attempts: 2,
};

const batchRecord: TaskRecord = {
  id: "p-1:batch:b-1",
  projectId: "p-1",
  projectName: "测试项目",
  name: "批量写作",
  stage: "gpt-test",
  detail: "已处理 1/3 节",
  status: "failed",
  startedAt,
  finishedAt,
  aiCalls: 2,
  logs: [{ at: startedAt, level: "info", message: "已登记批量请求。" }],
  batchTask,
};

const items: SectionBatchItem[] = [
  {
    chapterId: "ch-1",
    number: "1.1",
    title: "概述",
    status: "completed",
    attempts: 1,
  },
  {
    chapterId: "ch-2",
    number: "1.2",
    title: "措施",
    status: "failed",
    attempts: 2,
    failure: { phase: "transport", reason: "timeout" },
  },
  {
    chapterId: "ch-3",
    number: "1.3",
    title: "保障",
    status: "blocked",
    attempts: 0,
    reason: "fact_required",
  },
];

const build = (
  tasks: TaskRecord[],
  batchItems = new Map<string, SectionBatchItem[]>(),
) => buildTaskLogText({ tasks, batchItems, exportedAt: finishedAt });

describe("任务日志文本（功能需求 FR-TSK-05）", () => {
  it("按任务、阶段、对象记录，错误能定位到输入章节", () => {
    const text = build([modelRecord]);
    expect(text).toContain("任务数：1");
    expect(text).toContain("[1/1] 单节模型写作 · 失败");
    expect(text).toContain("项目：测试项目");
    expect(text).toContain("对象：技术方案");
    expect(text).toContain("章节：ch-1");
    expect(text).toContain("阶段：gpt-test");
    expect(text).toContain("耗时：1234 毫秒");
    expect(text).toContain("用量：输入 100 tokens，输出 200 tokens");
    expect(text).toContain("候选第 12 行格式无效。可重新生成。");
  });

  it("批量任务带上小节状态、尝试次数和失败或未发送原因", () => {
    const text = build([batchRecord], new Map([[batchRecord.id, items]]));
    expect(text).toContain("1.1 概述 · 已完成");
    expect(text).toContain("1.2 措施 · 失败 · 第 2 次 · 模型响应超时。");
    expect(text).toContain("1.3 保障 · 未发送 · 请先确认服务期限。");
  });

  it("知识引用校验失败时说明具体原因", () => {
    const failed: SectionBatchItem = {
      ...items[1],
      failure: { phase: "output", reason: "knowledge" },
    };
    const text = build([batchRecord], new Map([[batchRecord.id, [failed]]]));
    expect(text).toContain("无效或重复的知识片段编号");
  });

  it("小节明细读不到时照常导出其余日志并注明", () => {
    const text = build([batchRecord]);
    expect(text).toContain("明细读取失败，未包含小节状态。");
    expect(text).toContain("已登记批量请求。");
  });

  it("没有任务时只写表头", () => {
    expect(build([])).toContain("任务数：0");
  });
});
