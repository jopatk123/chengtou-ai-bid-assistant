import type { AnalysisItem, ScoreItem } from "../queries/viewModels";
import { ADDENDUM, ref, TENDER } from "./sources";

const parsedAt = "2026-12-07T10:02:00+08:00";

const provenance = (taskName: string, materials: string[]) => ({
  taskName,
  model: "deepseek-flash",
  createdAt: parsedAt,
  materials,
});

const TENDER_SCOPE = "招标文件（第一标段工作副本）";

export const scoreItems: ScoreItem[] = [
  {
    id: "s-1",
    category: "technical",
    name: "运维服务方案",
    points: 15,
    criterion: "方案完整、措施具体、针对性强得 12–15 分",
    source: ref(TENDER, 124, "招标文件 · 块 124"),
    mappedNodeId: "n-2",
  },
  {
    id: "s-2",
    category: "technical",
    name: "巡查与故障处置",
    points: 12,
    criterion: "巡查制度健全、处置流程清晰得 9–12 分",
    source: ref(TENDER, 125, "招标文件 · 块 125"),
    mappedNodeId: "n-3",
  },
  {
    id: "s-3",
    category: "technical",
    name: "智慧照明平台运维",
    points: 10,
    criterion: "平台运维与数据分析方案完整得 8–10 分",
    source: ref(TENDER, 126, "招标文件 · 块 126"),
    mappedNodeId: "n-4",
  },
  {
    id: "s-4",
    category: "technical",
    name: "应急保障方案",
    points: 8,
    criterion: "专项预案完整、调配合理得 6–8 分",
    source: ref(TENDER, 127, "招标文件 · 块 127"),
    mappedNodeId: "n-5",
  },
  {
    id: "s-5",
    category: "technical",
    name: "人员配置",
    points: 9,
    criterion: "负责人高级职称 3 分；高压电工不少于 10 人 6 分",
    source: ref(TENDER, 128, "招标文件 · 块 128"),
    mappedNodeId: "n-6",
  },
  {
    id: "s-6",
    category: "technical",
    name: "安全文明施工与环保措施",
    points: 6,
    criterion: "措施完善、责任落实到人得 4–6 分",
    source: ref(TENDER, 129, "招标文件 · 块 129"),
    mappedNodeId: "n-7",
  },
  {
    id: "s-7",
    category: "business",
    name: "类似业绩",
    points: 10,
    criterion: "每项 2 分，最高 10 分",
    source: ref(TENDER, 131, "招标文件 · 块 131"),
  },
  {
    id: "s-8",
    category: "business",
    name: "企业资质与认证",
    points: 8,
    criterion: "照明一级资质 4 分；三体系认证各 1 分",
    source: ref(TENDER, 132, "招标文件 · 块 132"),
  },
  {
    id: "s-9",
    category: "business",
    name: "售后服务承诺",
    points: 7,
    criterion: "承诺完善得 1–7 分",
    source: ref(TENDER, 132, "招标文件 · 块 132"),
  },
];

export const analysis: AnalysisItem[] = [
  {
    key: "projectOverview",
    title: "项目概述",
    group: "project",
    required: true,
    state: "found",
    body: {
      kind: "text",
      paragraphs: [
        "本项目为福州市城区道路照明设施的三年期运维服务，第一标段覆盖鼓楼区、台江区，约 16,200 盏路灯及配套箱变、配电箱。",
        "服务内容包括日常巡查、维护保养、故障抢修、智慧照明管理平台运维和重大活动照明保障，考核以亮灯率和故障响应时限为核心指标。",
      ],
      sources: [
        ref(TENDER, 11, "招标文件 · 块 11"),
        ref(TENDER, 135, "招标文件 · 块 135"),
      ],
    },
    provenance: provenance("招标解析：项目概述", [TENDER_SCOPE]),
  },
  {
    key: "projectInfo",
    title: "项目信息",
    group: "project",
    required: true,
    state: "found",
    userEdited: true,
    body: {
      kind: "fields",
      fields: [
        {
          label: "项目名称",
          value: "福州市城区智慧路灯运维服务项目",
          source: ref(TENDER, 11, "块 11"),
        },
        {
          label: "项目编号",
          value: "FZCG-2026-GK-0417",
          source: ref(TENDER, 11, "块 11"),
        },
        { label: "采购方式", value: "公开招标" },
        {
          label: "预算金额",
          value: "1,380 万元（第一标段）",
          source: ref(TENDER, 11, "块 11"),
        },
        {
          label: "服务期限",
          value: "三年，自合同签订之日起",
          source: ref(TENDER, 136, "块 136"),
        },
        {
          label: "服务地点",
          value: "福州市鼓楼区、台江区城区",
          source: ref(TENDER, 135, "块 135"),
        },
      ],
    },
    provenance: provenance("招标解析：项目信息", [TENDER_SCOPE]),
  },
  {
    key: "partAInfo",
    title: "甲方信息",
    group: "project",
    required: true,
    state: "found",
    body: {
      kind: "fields",
      fields: [
        {
          label: "采购人",
          value: "福州市城市管理委员会",
          source: ref(TENDER, 12, "块 12"),
        },
        { label: "联系人", value: null },
        { label: "联系电话", value: null },
      ],
    },
    provenance: provenance("招标解析：甲方信息", [TENDER_SCOPE]),
  },
  {
    key: "agentInfo",
    title: "代理机构信息",
    group: "project",
    required: false,
    state: "found",
    body: {
      kind: "fields",
      fields: [
        {
          label: "代理机构",
          value: "福建省闽招招标代理有限公司",
          source: ref(TENDER, 12, "块 12"),
        },
      ],
    },
    provenance: provenance("招标解析：代理机构信息", [TENDER_SCOPE]),
  },
  {
    key: "keyInfo",
    title: "投标关键节点",
    group: "time",
    required: false,
    state: "found",
    body: {
      kind: "fields",
      fields: [
        {
          label: "投标截止",
          value: "2026-12-28 09:30（补遗第 1 号延期）",
          source: ref(ADDENDUM, 10, "补遗 1 · 块 10"),
        },
        {
          label: "开标时间",
          value: "2026-12-28 09:30",
          source: ref(ADDENDUM, 10, "补遗 1 · 块 10"),
        },
        {
          label: "开标地点",
          value: "福州市公共资源交易中心 3 楼第 2 开标室",
          source: ref(TENDER, 13, "块 13"),
        },
      ],
    },
    provenance: provenance("招标解析：投标关键节点", [
      TENDER_SCOPE,
      "补遗文件第 1 号",
    ]),
  },
  {
    key: "marginInfo",
    title: "投标保证金",
    group: "time",
    required: false,
    state: "not_applicable",
    reason: "招标文件第一章明确本项目不收取投标保证金（块 14）。",
  },
  {
    key: "qualificationReview",
    title: "资格性审查",
    group: "qualification",
    required: false,
    state: "found",
    body: {
      kind: "text",
      paragraphs: [
        "投标人须具有城市及道路照明工程专业承包资质，并具备有效的安全生产许可证。",
        "拟派项目负责人须具有电气相关专业中级及以上职称。",
      ],
      sources: [ref(TENDER, 128, "招标文件 · 块 128")],
    },
    provenance: provenance("招标解析：资格性审查", [TENDER_SCOPE]),
  },
  {
    key: "complianceCheck",
    title: "符合性检查",
    group: "qualification",
    required: false,
    state: "found",
    body: {
      kind: "text",
      paragraphs: [
        "投标文件须按第六章格式编制，服务期限、服务范围不得低于采购需求。",
      ],
      sources: [ref(TENDER, 136, "招标文件 · 块 136")],
    },
    provenance: provenance("招标解析：符合性检查", [TENDER_SCOPE]),
  },
  {
    key: "responseFileRequirements",
    title: "响应文件要求",
    group: "qualification",
    required: true,
    state: "found",
    body: {
      kind: "text",
      paragraphs: [
        "技术部分须按评分标准顺序编排，并在目录中标注对应评分项。",
        "正文统一使用 A4 纸张，宋体小四号，1.5 倍行距，每页标注页码。",
      ],
      sources: [ref(TENDER, 121, "招标文件 · 块 121")],
    },
    provenance: provenance("招标解析：响应文件要求", [TENDER_SCOPE]),
  },
  {
    key: "discardedBids",
    title: "无效标与废标项",
    group: "qualification",
    required: false,
    state: "found",
    body: {
      kind: "risks",
      explicit: [
        {
          text: "投标人只能中一个标段，同时投两个标段须分别递交投标文件。",
          source: ref(TENDER, 14, "招标文件 · 块 14"),
        },
        {
          text: "服务期限低于三年的投标作无效标处理。",
          source: ref(TENDER, 136, "招标文件 · 块 136"),
        },
      ],
      experience: [
        {
          text: "技术方案中出现其他项目名称或采购人名称",
          note: "同类项目常见扣分或废标原因，导出前建议全文检查。",
        },
      ],
    },
    provenance: provenance("招标解析：无效标与废标项", [TENDER_SCOPE]),
  },
  {
    key: "techRequirements",
    title: "技术评分要求",
    group: "scoring",
    required: true,
    state: "found",
    body: {
      kind: "scores",
      scoreItemIds: ["s-1", "s-2", "s-3", "s-4", "s-5", "s-6"],
    },
    provenance: provenance("招标解析：技术评分要求", [TENDER_SCOPE]),
  },
  {
    key: "businessScoring",
    title: "商务评分要求",
    group: "scoring",
    required: false,
    state: "found",
    body: { kind: "scores", scoreItemIds: ["s-7", "s-8", "s-9"] },
    provenance: provenance("招标解析：商务评分要求", [TENDER_SCOPE]),
  },
  {
    key: "evaluationBid",
    title: "评标要求",
    group: "scoring",
    required: false,
    state: "found",
    body: {
      kind: "fields",
      fields: [
        {
          label: "评标方法",
          value: "综合评分法",
          source: ref(TENDER, 121, "块 121"),
        },
        {
          label: "分值构成",
          value: "技术 60 · 商务 25 · 价格 15",
          source: ref(TENDER, 121, "块 121"),
        },
      ],
    },
    provenance: provenance("招标解析：评标要求", [TENDER_SCOPE]),
  },
  {
    key: "deliveryAndServiceRequirements",
    title: "交货和服务要求",
    group: "delivery",
    required: true,
    state: "found",
    body: {
      kind: "fields",
      fields: [
        {
          label: "亮灯率",
          value: "主干道 ≥ 98%，次干道及支路 ≥ 96%",
          source: ref(TENDER, 138, "块 138"),
        },
        {
          label: "故障响应",
          value: "20 分钟响应，主干道 1.5 小时到场，12 小时修复",
          source: ref(ADDENDUM, 9, "补遗 1 · 块 9"),
        },
        {
          label: "巡查频次",
          value: "主干道每周 ≥ 2 次，次干道每周 ≥ 1 次",
          source: ref(TENDER, 140, "块 140"),
        },
        {
          label: "车辆配置",
          value: "高空作业车 ≥ 4 辆",
          source: ref(TENDER, 141, "块 141"),
        },
      ],
    },
    provenance: provenance("招标解析：交货和服务要求", [
      TENDER_SCOPE,
      "补遗文件第 1 号",
    ]),
  },
  {
    key: "procurementList",
    title: "采购清单",
    group: "delivery",
    required: false,
    state: "failed",
    error:
      "模型输出未通过 schema 校验：items[3].quantity 应为数字。已自动修复 1 次，仍未通过。",
  },
  {
    key: "openBid",
    title: "开标要求",
    group: "contract",
    required: false,
    state: "found",
    body: {
      kind: "text",
      paragraphs: ["投标人法定代表人或授权代表须携带身份证原件参加开标会。"],
      sources: [ref(TENDER, 13, "招标文件 · 块 13")],
    },
    provenance: provenance("招标解析：开标要求", [TENDER_SCOPE]),
  },
  {
    key: "signingProcess",
    title: "合同授予与签订",
    group: "contract",
    required: false,
    state: "found",
    body: {
      kind: "text",
      paragraphs: ["中标通知书发出之日起 30 日内签订合同。"],
      sources: [ref(TENDER, 136, "招标文件 · 块 136")],
    },
    provenance: provenance("招标解析：合同授予与签订", [TENDER_SCOPE]),
  },
  {
    key: "terminationCondition",
    title: "合同解除和终止",
    group: "contract",
    required: false,
    state: "not_mentioned",
    reason: "招标文件未单列合同解除条款，以采购合同范本为准。",
  },
];
