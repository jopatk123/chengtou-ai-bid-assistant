import type {
  AiCallItem,
  OutlineNode,
  TaskItem,
  TodoItem,
} from "../queries/viewModels";

type Leaf = Omit<OutlineNode, "children">;

const leaf = (
  id: string,
  title: string,
  status: OutlineNode["status"],
  targetWords: number,
  extra: Partial<Leaf> = {},
): OutlineNode => ({ id, title, mode: "ai", status, targetWords, ...extra });

const chapter = (
  node: Omit<OutlineNode, "children" | "included"> & { included?: boolean },
  children: OutlineNode[] = [],
): OutlineNode => ({
  included: true,
  ...node,
  ...(children.length ? { children } : {}),
});

export const outline: OutlineNode[] = [
  chapter(
    {
      id: "n-1",
      title: "项目理解与需求分析",
      mode: "ai",
      status: "draft",
      attribute: "technical",
    },
    [
      leaf("n-1-1", "项目概况与服务范围", "draft", 1800, { words: 1860 }),
      leaf("n-1-2", "路灯设施现状分析", "edited", 2400, {
        words: 2410,
        requirement:
          "结合招标文件附件的设施清单，按区域说明灯杆、灯具、配电箱数量与老化情况。",
      }),
      leaf("n-1-3", "服务重点与难点分析", "draft", 2200, { words: 2130 }),
    ],
  ),
  chapter(
    {
      id: "n-2",
      title: "运维服务方案",
      mode: "ai",
      status: "stale",
      attribute: "technical",
      scoreItemIds: ["s-1"],
    },
    [
      leaf("n-2-1", "运维管理体系", "edited", 3000, { words: 3020 }),
      leaf("n-2-2", "日常维护保养方案", "draft", 2800, { words: 2780 }),
      leaf("n-2-3", "亮灯率保障措施", "stale", 2000, {
        words: 1950,
        requirement: "主干道亮灯率不低于 98%、次干道不低于 96%，写明考核口径。",
      }),
    ],
  ),
  chapter(
    {
      id: "n-3",
      title: "巡查与故障处置",
      mode: "ai",
      status: "stale",
      attribute: "technical",
      scoreItemIds: ["s-2"],
    },
    [
      leaf("n-3-1", "巡查制度与频次", "draft", 1800, { words: 1680 }),
      leaf("n-3-2", "故障响应与处置流程", "stale", 2200, {
        words: 2240,
        requirement:
          "按故障等级说明响应、到场、修复时限，附处置流程图；时限以项目事实为准。",
      }),
      leaf("n-3-3", "故障处置技术措施", "not_started", 2000),
    ],
  ),
  chapter(
    {
      id: "n-4",
      title: "智慧照明平台运维",
      mode: "ai",
      status: "failed",
      attribute: "technical",
      scoreItemIds: ["s-3"],
    },
    [
      leaf("n-4-1", "平台架构与运维内容", "draft", 2000, { words: 2050 }),
      leaf("n-4-2", "数据监测与能耗分析", "failed", 2000),
    ],
  ),
  chapter(
    {
      id: "n-5",
      title: "应急保障方案",
      mode: "ai",
      status: "not_started",
      attribute: "technical",
      scoreItemIds: ["s-4"],
    },
    [
      leaf("n-5-1", "应急组织机构", "not_started", 1200),
      leaf("n-5-2", "台风暴雨应急预案", "not_started", 1800),
      leaf("n-5-3", "重大活动照明保障", "not_started", 1500),
    ],
  ),
  chapter(
    {
      id: "n-6",
      title: "人员配置与组织架构",
      mode: "ai",
      status: "draft",
      attribute: "technical",
      scoreItemIds: ["s-5"],
    },
    [
      leaf("n-6-1", "项目组织机构", "draft", 1400, { words: 1320 }),
      {
        id: "n-6-2",
        title: "主要人员配置表",
        mode: "manual",
        status: "not_started",
        requirement: "按资信库员工填写，附证书编号；不由 AI 生成。",
      },
    ],
  ),
  chapter(
    {
      id: "n-7",
      title: "安全文明施工与环保措施",
      mode: "ai",
      status: "not_started",
      attribute: "technical",
      scoreItemIds: ["s-6"],
    },
    [
      leaf("n-7-1", "安全生产管理", "not_started", 1500),
      leaf("n-7-2", "文明施工与环境保护", "not_started", 1200),
    ],
  ),
  chapter({
    id: "n-8",
    title: "技术偏离表",
    mode: "rule",
    status: "not_started",
    attribute: "technical",
    requirement: "按招标文件第六章格式逐条响应技术要求，无偏离写「无偏离」。",
  }),
  chapter({
    id: "n-9",
    title: "类似项目业绩证明",
    mode: "manual",
    status: "not_started",
    attribute: "performance",
    included: false,
  }),
];

export const tasks: TaskItem[] = [
  {
    id: "t-1",
    name: "批量写作：第 3–5 章",
    status: "running",
    progress: 0.42,
    detail: "正在写作 4.1 平台架构与运维内容（3/7）",
    startedAt: "2026-12-09T08:21:00+08:00",
  },
  {
    id: "t-2",
    name: "生成配图：2.1 运维管理体系组织图",
    status: "queued",
    detail: "等待写作任务释放并发额度",
    startedAt: "2026-12-09T08:22:00+08:00",
  },
  {
    id: "t-3",
    name: "写作：4.2 数据监测与能耗分析",
    status: "failed",
    detail: "模型请求超时（120 秒），已重试 2 次",
    startedAt: "2026-12-09T08:05:00+08:00",
  },
  {
    id: "t-4",
    name: "导入并转换：答疑澄清.pdf",
    status: "failed",
    detail: "文件已加密，无法读取文本",
    startedAt: "2026-12-07T09:13:00+08:00",
  },
  {
    id: "t-5",
    name: "招标解析：18 项",
    status: "succeeded",
    detail: "17 项完成，1 项可选项失败",
    startedAt: "2026-12-07T09:40:00+08:00",
  },
];

export const todos: TodoItem[] = [
  {
    id: "d-1",
    kind: "confirm",
    title: "补遗条款「4.2.4 车辆配置」尚未确认以哪份为准",
    origin: "补遗文件第 1 号",
    step: "import",
  },
  {
    id: "d-2",
    kind: "stale",
    title: "事实「故障响应时限」已变更，「3.2 故障响应与处置流程」待复核",
    origin: "项目事实",
    step: "writing",
    nodeId: "n-3-2",
  },
  {
    id: "d-3",
    kind: "stale",
    title: "事实「主干道亮灯率」已变更，「2.3 亮灯率保障措施」待复核",
    origin: "项目事实",
    step: "writing",
    nodeId: "n-2-3",
  },
  {
    id: "d-4",
    kind: "failed",
    title: "写作失败：4.2 数据监测与能耗分析",
    origin: "任务 · 写作",
    step: "writing",
    nodeId: "n-4-2",
  },
  {
    id: "d-5",
    kind: "failed",
    title: "可选解析项「采购清单」执行失败",
    origin: "任务 · 招标解析",
    step: "analysis",
  },
  {
    id: "d-6",
    kind: "uncertain",
    title: "事实「高空作业车数量」无法从资料确定，已留占位",
    origin: "项目事实 · 缺值策略",
    step: "facts",
  },
  {
    id: "d-7",
    kind: "failed",
    title: "导入失败：答疑澄清.pdf（文件已加密）",
    origin: "任务 · 导入",
    step: "import",
  },
];

export const aiCalls: AiCallItem[] = [
  {
    id: "c-1",
    taskName: "写作：4.1 平台架构与运维内容",
    model: "deepseek-flash",
    inputTokens: 18_420,
    outputTokens: 4_216,
    durationMs: 48_300,
    at: "2026-12-09T08:31:00+08:00",
    ok: true,
  },
  {
    id: "c-2",
    taskName: "写作：4.2 数据监测与能耗分析",
    model: "deepseek-flash",
    inputTokens: 17_980,
    outputTokens: 0,
    durationMs: 120_000,
    at: "2026-12-09T08:09:00+08:00",
    ok: false,
  },
  {
    id: "c-3",
    taskName: "写作：3.1 巡查制度与频次",
    model: "deepseek-flash",
    inputTokens: 16_204,
    outputTokens: 3_588,
    durationMs: 41_900,
    at: "2026-12-09T08:02:00+08:00",
    ok: true,
  },
  {
    id: "c-4",
    taskName: "配图：1.2 路灯设施分布示意",
    model: "doubao-seedream-5-0-flash",
    inputTokens: 612,
    outputTokens: 0,
    durationMs: 14_200,
    at: "2026-12-09T07:58:00+08:00",
    ok: true,
  },
  {
    id: "c-5",
    taskName: "招标解析：技术评分要求",
    model: "deepseek-flash",
    inputTokens: 32_870,
    outputTokens: 2_904,
    durationMs: 36_400,
    at: "2026-12-07T09:46:00+08:00",
    ok: true,
  },
];
