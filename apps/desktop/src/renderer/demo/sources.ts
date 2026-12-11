import type {
  AddendumItem,
  BidScope,
  Provenance,
  SourceFile,
} from "../queries/viewModels";

export const TENDER = "f-tender";
export const ADDENDUM = "f-addendum-1";

export const ref = (fileId: string, ordinal: number, label: string) => ({
  fileId,
  ordinal,
  label,
});

const addendumRef = (fileId: string, ordinal: number, label: string) => ({
  fileId,
  generation: 1,
  ordinal,
  label,
});

export const sources: SourceFile[] = [
  {
    id: TENDER,
    name: "招标文件（福州市城区智慧路灯运维服务）.docx",
    kind: "docx",
    role: "tender",
    sizeBytes: 2_516_480,
    blockCount: 1286,
    status: "converted",
    importedAt: "2026-12-07T09:12:00+08:00",
    blocks: [
      { ordinal: 10, kind: "heading", level: 1, text: "第一章 投标邀请" },
      {
        ordinal: 11,
        kind: "paragraph",
        text: "项目编号：FZCG-2026-GK-0417。本项目分两个标段：第一标段为鼓楼区、台江区，约 16,200 盏路灯，预算 1,380 万元；第二标段为晋安区，约 12,400 盏路灯，预算 1,050 万元。",
      },
      {
        ordinal: 12,
        kind: "paragraph",
        text: "采购人：福州市城市管理委员会；采购代理机构：福建省闽招招标代理有限公司。",
      },
      {
        ordinal: 13,
        kind: "paragraph",
        text: "投标截止时间及开标时间：2026 年 12 月 21 日 9:30（北京时间），地点：福州市公共资源交易中心 3 楼第 2 开标室。",
      },
      {
        ordinal: 14,
        kind: "paragraph",
        text: "本项目不收取投标保证金。投标人可就一个或多个标段投标，但只能中一个标段。",
      },
      { ordinal: 120, kind: "heading", level: 1, text: "第三章 评标办法" },
      {
        ordinal: 121,
        kind: "paragraph",
        text: "3.1 本项目采用综合评分法，满分 100 分，其中技术部分 60 分，商务部分 25 分，价格部分 15 分。",
      },
      { ordinal: 122, kind: "heading", level: 2, text: "3.2 技术评分标准" },
      {
        ordinal: 123,
        kind: "table",
        text: "评分项|分值|评分标准\n运维服务方案|15|方案完整、措施具体、针对性强得 12–15 分\n巡查与故障处置|12|巡查制度健全、处置流程清晰得 9–12 分\n智慧照明平台运维|10|平台运维内容完整、数据分析能力强得 8–10 分",
      },
      {
        ordinal: 124,
        kind: "paragraph",
        text: "（1）运维服务方案：针对本项目路灯设施现状提出运维服务方案，内容完整、措施具体、针对性强的得 12–15 分；内容较完整的得 7–11 分；内容简单的得 0–6 分。",
      },
      {
        ordinal: 125,
        kind: "paragraph",
        text: "（2）巡查与故障处置：巡查制度健全、频次满足采购需求、故障处置流程清晰可行的得 9–12 分；基本满足的得 5–8 分；其余得 0–4 分。",
      },
      {
        ordinal: 126,
        kind: "paragraph",
        text: "（3）智慧照明平台运维：对现有单灯控制系统和能耗监测平台提出运维与数据分析方案的得 8–10 分；方案一般的得 4–7 分。",
      },
      {
        ordinal: 127,
        kind: "paragraph",
        text: "（4）应急保障方案：针对台风、暴雨、重大活动保障制定专项预案，人员车辆调配合理的得 6–8 分。",
      },
      {
        ordinal: 128,
        kind: "paragraph",
        text: "（5）人员配置：拟派项目负责人具有电气相关专业高级职称的得 3 分；配备持高压电工证人员不少于 10 人的得 6 分。",
      },
      {
        ordinal: 129,
        kind: "paragraph",
        text: "（6）安全文明施工与环保措施：措施完善、责任落实到人的得 4–6 分。",
      },
      { ordinal: 130, kind: "heading", level: 2, text: "3.3 商务评分标准" },
      {
        ordinal: 131,
        kind: "paragraph",
        text: "（1）类似业绩：2023 年 1 月 1 日以来承担过城市道路照明运维项目的，每项得 2 分，最高 10 分。",
      },
      {
        ordinal: 132,
        kind: "paragraph",
        text: "（2）企业资质与认证：具有城市及道路照明工程专业承包一级资质的得 4 分；具有质量、环境、职业健康安全管理体系认证的各得 1 分；售后服务承诺完善的得 1–7 分。",
      },
      { ordinal: 133, kind: "heading", level: 1, text: "第四章 采购需求" },
      { ordinal: 134, kind: "heading", level: 2, text: "4.1 项目概况" },
      {
        ordinal: 135,
        kind: "paragraph",
        text: "本项目服务范围为福州市鼓楼区、台江区、晋安区城区主次干道路灯设施，共计约 28,600 盏路灯、412 台箱变及配电箱，以及智慧照明管理平台一套。",
      },
      {
        ordinal: 136,
        kind: "paragraph",
        text: "服务期限：三年，自合同签订之日起计算。",
      },
      { ordinal: 137, kind: "heading", level: 2, text: "4.2 服务要求" },
      {
        ordinal: 138,
        kind: "paragraph",
        text: "4.2.1 亮灯率：主干道亮灯率不低于 98%，次干道及支路不低于 96%。",
      },
      {
        ordinal: 139,
        kind: "paragraph",
        text: "4.2.2 故障响应：接到报修后 30 分钟内响应，主干道 2 小时内到场处置，一般故障 24 小时内修复。",
      },
      {
        ordinal: 140,
        kind: "paragraph",
        text: "4.2.3 巡查频次：主干道夜间巡查每周不少于 2 次，次干道每周不少于 1 次。",
      },
      {
        ordinal: 141,
        kind: "paragraph",
        text: "4.2.4 投标人应配备高空作业车不少于 4 辆，抢修车辆不少于 2 辆。",
      },
    ],
  },
  {
    id: ADDENDUM,
    name: "补遗文件第 1 号.docx",
    kind: "docx",
    role: "addendum",
    sizeBytes: 88_064,
    blockCount: 42,
    status: "converted",
    importedAt: "2026-12-07T09:12:00+08:00",
    blocks: [
      { ordinal: 8, kind: "heading", level: 1, text: "补遗文件第 1 号" },
      {
        ordinal: 9,
        kind: "paragraph",
        text: "一、招标文件第 4.2.2 条修改为：接到报修后 20 分钟内响应，主干道 1.5 小时内到场处置，一般故障 12 小时内修复。",
      },
      {
        ordinal: 10,
        kind: "paragraph",
        text: "二、投标截止时间及开标时间延期至 2026 年 12 月 28 日 9:30，地点不变。",
      },
      {
        ordinal: 11,
        kind: "paragraph",
        text: "三、删除招标文件第 4.2.4 条中「抢修车辆不少于 2 辆」的要求。",
      },
    ],
  },
  {
    id: "f-boq",
    name: "工程量清单.xlsx",
    kind: "xlsx",
    role: "tender",
    sizeBytes: 319_488,
    blockCount: 214,
    status: "converted",
    importedAt: "2026-12-07T09:13:00+08:00",
    blocks: [],
  },
  {
    id: "f-clarify",
    name: "答疑澄清.pdf",
    kind: "pdf",
    role: "clarification",
    sizeBytes: 1_205_862,
    blockCount: 0,
    status: "failed",
    error:
      "文件已加密，无法读取文本。请在 WPS 中另存为未加密的 PDF 后重新导入。",
    importedAt: "2026-12-07T09:13:00+08:00",
    blocks: [],
  },
];

export const bidScopes: BidScope[] = [
  {
    id: "scope-1",
    name: "第一标段：鼓楼区、台江区",
    summary: "约 16,200 盏路灯及配套箱变、配电箱",
    budget: "1,380 万元",
    selected: true,
    source: ref(TENDER, 11, "招标文件 · 块 11"),
  },
  {
    id: "scope-2",
    name: "第二标段：晋安区",
    summary: "约 12,400 盏路灯及配套箱变、配电箱",
    budget: "1,050 万元",
    selected: false,
    source: ref(TENDER, 11, "招标文件 · 块 11"),
  },
];

export const bidScopeProvenance: Provenance = {
  taskName: "标段识别",
  model: "deepseek-flash",
  createdAt: "2026-12-07T09:20:00+08:00",
  materials: ["招标文件（全文）"],
};

export const addenda: AddendumItem[] = [
  {
    key: "ad-1",
    kind: "modify",
    origin: "rule",
    clause: "4.2.2 故障响应",
    change:
      "响应 30 分钟 → 20 分钟；到场 2 小时 → 1.5 小时；修复 24 小时 → 12 小时",
    original: addendumRef(TENDER, 139, "招标文件 · 块 139"),
    revised: addendumRef(ADDENDUM, 9, "补遗 1 · 块 9"),
    decision: "adopt_revised",
  },
  {
    key: "ad-2",
    kind: "modify",
    origin: "rule",
    clause: "投标截止时间",
    change: "12 月 21 日 9:30 → 12 月 28 日 9:30",
    original: addendumRef(TENDER, 13, "招标文件 · 块 13"),
    revised: addendumRef(ADDENDUM, 10, "补遗 1 · 块 10"),
    decision: "adopt_revised",
  },
  {
    key: "ad-3",
    kind: "repeal",
    origin: "rule",
    clause: "4.2.4 车辆配置",
    change: "删除「抢修车辆不少于 2 辆」",
    original: addendumRef(TENDER, 141, "招标文件 · 块 141"),
    revised: addendumRef(ADDENDUM, 11, "补遗 1 · 块 11"),
    decision: "pending",
  },
];
