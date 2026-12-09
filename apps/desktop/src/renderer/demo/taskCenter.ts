import type { TaskRecord } from "../queries/tasks";
import type { TaskItem } from "../queries/viewModels";
import { projects, STREETLIGHT } from "./projects";
import { tasks } from "./workbench";

const nameOf = (id: string) =>
  projects.find((project) => project.id === id)?.name ?? id;

type Extra = Omit<TaskRecord, keyof TaskItem | "projectName">;

const STREETLIGHT_EXTRA: Record<string, Extra> = {
  "t-1": {
    projectId: STREETLIGHT,
    stage: "写作正文（3/7）",
    aiCalls: 6,
    logs: [
      {
        at: "2026-12-09T08:21:00+08:00",
        level: "info",
        message: "开始批量写作，共 7 节，文本并发 3",
      },
      {
        at: "2026-12-09T08:24:10+08:00",
        level: "info",
        message: "3.1 巡查制度与频次：完成，3,588 tokens",
      },
      {
        at: "2026-12-09T08:27:40+08:00",
        level: "warn",
        message: "3.3 故障处置技术措施：上游限流，退避 8 秒后重试",
      },
      {
        at: "2026-12-09T08:31:00+08:00",
        level: "info",
        message: "4.1 平台架构与运维内容：完成，4,216 tokens",
      },
    ],
  },
  "t-2": {
    projectId: STREETLIGHT,
    stage: "排队",
    aiCalls: 0,
    logs: [
      {
        at: "2026-12-09T08:22:00+08:00",
        level: "info",
        message: "已入队，等待图像并发额度",
      },
    ],
  },
  "t-3": {
    projectId: STREETLIGHT,
    stage: "调用模型",
    finishedAt: "2026-12-09T08:11:00+08:00",
    aiCalls: 3,
    logs: [
      {
        at: "2026-12-09T08:05:00+08:00",
        level: "info",
        message: "装配上下文：评分项 1、事实 2、知识条目 1",
      },
      {
        at: "2026-12-09T08:07:00+08:00",
        level: "warn",
        message: "第 1 次请求超时（120 秒），准备重试",
      },
      {
        at: "2026-12-09T08:09:00+08:00",
        level: "warn",
        message: "第 2 次请求超时（120 秒），准备重试",
      },
      {
        at: "2026-12-09T08:11:00+08:00",
        level: "error",
        message: "已达最大重试次数，保留上次成功版本（无）",
      },
    ],
  },
  "t-4": {
    projectId: STREETLIGHT,
    stage: "读取文件",
    finishedAt: "2026-12-07T09:13:04+08:00",
    aiCalls: 0,
    logs: [
      {
        at: "2026-12-07T09:13:00+08:00",
        level: "error",
        message:
          "答疑澄清.pdf：文件已加密，无法读取文本。请在 WPS 另存为未加密的 PDF 后重新导入",
      },
    ],
  },
  "t-5": {
    projectId: STREETLIGHT,
    stage: "完成",
    finishedAt: "2026-12-07T09:52:00+08:00",
    aiCalls: 18,
    logs: [
      {
        at: "2026-12-07T09:40:00+08:00",
        level: "info",
        message: "开始解析 18 项，文本并发 3",
      },
      {
        at: "2026-12-07T09:49:00+08:00",
        level: "warn",
        message: "采购清单：工作量清单表头无法识别，已标记失败",
      },
      {
        at: "2026-12-07T09:52:00+08:00",
        level: "info",
        message: "17 项完成，1 项可选项失败",
      },
    ],
  },
};

export const taskCenter: TaskRecord[] = [
  ...tasks.map((task) => ({
    ...task,
    ...STREETLIGHT_EXTRA[task.id]!,
    projectName: nameOf(STREETLIGHT),
  })),
  {
    id: "t-6",
    name: "目录生成：子目录",
    status: "paused",
    progress: 0.6,
    detail: "用户暂停，已生成 4/7 章的子目录",
    startedAt: "2026-12-08T16:40:00+08:00",
    projectId: "p-sewage",
    projectName: nameOf("p-sewage"),
    stage: "生成子目录（4/7）",
    aiCalls: 4,
    logs: [
      {
        at: "2026-12-08T16:40:00+08:00",
        level: "info",
        message: "按目标字数 60,000 估算小节数量",
      },
      {
        at: "2026-12-08T16:52:00+08:00",
        level: "info",
        message: "用户暂停；已完成的 4 章保留，继续时从第 5 章开始",
      },
    ],
  },
  {
    id: "t-7",
    name: "招标解析：18 项",
    status: "succeeded",
    detail: "18 项全部完成",
    startedAt: "2026-12-08T15:10:00+08:00",
    finishedAt: "2026-12-08T15:24:00+08:00",
    projectId: "p-sewage",
    projectName: nameOf("p-sewage"),
    stage: "完成",
    aiCalls: 18,
    logs: [
      {
        at: "2026-12-08T15:24:00+08:00",
        level: "info",
        message: "18 项全部完成",
      },
    ],
  },
];
