import { expect, test } from "vitest";
import {
  buildFactDraftMaterial,
  type FactDraftBasis,
  type FactDraftSource,
} from "../../apps/desktop/src/main/modules/facts/fact-draft-basis";
import {
  checkFactDraftReply,
  prepareFactDraftRequest,
  toDraftCandidates,
} from "../../apps/desktop/src/main/modules/facts/fact-draft-material";

const source: FactDraftSource = {
  strategy: "placeholder",
  project: [
    { label: "项目名称", value: "智慧照明改造" },
    { label: "联系人电话", value: "0571-88886666" },
  ],
  servicePeriod: [{ label: "服务期限", value: "12 个月" }],
  scores: [
    { name: "项目经理", criterion: "提供项目经理姓名" },
    { name: "财务状况", criterion: "营业收入：5000 万元" },
  ],
  scoreRules: ["投标人须承诺质保期不少于 2 年"],
  responseRequirements: ["投标文件须包含技术方案"],
  projectOverview: ["采购人地址：杭州市西湖区"],
  outline: [
    { number: "1", title: "项目理解", depth: 1 },
    { number: "1.1", title: "联系方式：13800138000", depth: 2 },
  ],
  knowledge: [
    {
      documentId: "local-document-id",
      documentVersion: 3,
      documentTitle: "巡检作业指导书",
      heading: "巡检频次",
      text: "每日巡检一次，每周汇总巡检记录。",
      location: "第 2 段",
    },
    {
      documentId: "local-document-id",
      documentVersion: 3,
      documentTitle: "通讯录",
      heading: null,
      text: "联系电话：13900139000",
      location: "第 4 段",
    },
  ],
  library: {
    company: { name: "杭州城市照明工程有限公司" },
    certificates: [
      { name: "市政公用工程施工总承包二级", category: "施工资质" },
      { name: "联系电话：13900139000", category: "其他" },
    ],
    performances: [
      { projectName: "西湖区路灯改造", completedAt: "2024-06" },
      { projectName: "营业收入：5000 万元", completedAt: null },
    ],
  },
};

test("起草材料剔除标注了证件号、联系方式和财务值的条目并计数", () => {
  const { materialJson, excludedSensitive } = buildFactDraftMaterial(source);
  const material = JSON.parse(materialJson);
  expect(excludedSensitive).toBe(6);
  expect(material.strategy).toBe("placeholder");
  expect(material.project).toEqual([
    { label: "项目名称", value: "智慧照明改造" },
  ]);
  expect(material.servicePeriod).toEqual([
    { label: "服务期限", value: "12 个月" },
  ]);
  expect(material.scores).toEqual([
    { name: "项目经理", criterion: "提供项目经理姓名" },
  ]);
  expect(material.scoreRules).toEqual(["投标人须承诺质保期不少于 2 年"]);
  expect(material.responseRequirements).toEqual(["投标文件须包含技术方案"]);
  expect(material.projectOverview).toEqual(["采购人地址：杭州市西湖区"]);
  expect(material.outline).toEqual([
    { number: "1", title: "项目理解", depth: 1 },
  ]);
  expect(material.knowledge).toEqual([
    {
      id: "knowledge-1",
      documentTitle: "巡检作业指导书",
      heading: "巡检频次",
      text: "每日巡检一次，每周汇总巡检记录。",
    },
  ]);
  expect(materialJson).not.toContain("local-document-id");
  expect(materialJson).not.toContain("第 2 段");
  expect(material.library).toEqual({
    company: { name: "杭州城市照明工程有限公司" },
    certificates: [
      { name: "市政公用工程施工总承包二级", category: "施工资质" },
    ],
    performances: [{ projectName: "西湖区路灯改造", completedAt: "2024-06" }],
  });
  expect(materialJson).not.toContain("0571-88886666");
  expect(materialJson).not.toContain("13900139000");
  expect(materialJson).not.toContain("5000 万元");
});

test("知识标题和正文拆开的敏感值也会剔除，核对区与外发内容一致", () => {
  const { materialJson, evidence } = buildFactDraftMaterial({
    ...source,
    knowledge: [
      { ...source.knowledge[0], heading: "联系电话", text: "13900139000" },
    ],
  });
  expect(evidence.knowledge).toEqual([]);
  expect(JSON.parse(materialJson).knowledge).toEqual([]);
  expect(evidence.library).toEqual(JSON.parse(materialJson).library);
});

const { evidence } = buildFactDraftMaterial(source);

const item = {
  label: "项目经理",
  category: "person" as const,
  value: "张伟",
  sourceKind: "ai" as const,
  sourceNote: "评分标准要求提供姓名，材料未给出。",
  hardRequirement: false,
};

test("人员、资质、业绩、报价和硬性要求不补全，招标文件有依据的取值保留", () => {
  const groups = toDraftCandidates(
    {
      groups: [
        {
          title: "人员与业绩",
          items: [
            item,
            { ...item, label: "资质证书", category: "qualification" },
            { ...item, label: "类似业绩", category: "performance" },
            { ...item, label: "投标报价", category: "price" },
            {
              ...item,
              label: "质保承诺",
              category: "service",
              hardRequirement: true,
            },
            {
              ...item,
              label: "服务期限",
              category: "schedule",
              hardRequirement: true,
            },
            {
              ...item,
              label: "服务期限",
              category: "schedule",
              sourceKind: "tender",
              value: "12 个月",
            },
            { ...item, label: "实施地点", category: "other" },
          ],
        },
      ],
    },
    "fabricate",
    evidence,
  );

  const blocked = groups[0].items
    .filter((candidate) => candidate.blockedReason !== undefined)
    .map((candidate) => candidate.label);
  expect(blocked).toEqual([
    "项目经理",
    "资质证书",
    "类似业绩",
    "投标报价",
    "质保承诺",
    "服务期限",
  ]);
  expect(
    groups[0].items
      .filter((candidate) => candidate.blockedReason !== undefined)
      .every((candidate) => candidate.value === null),
  ).toBe(true);
  expect(
    groups[0].items
      .filter((candidate) => candidate.blockedReason === undefined)
      .map((candidate) => [candidate.label, candidate.value]),
  ).toEqual([
    ["服务期限", "12 个月"],
    ["实施地点", "张伟"],
  ]);
  expect(
    groups[0].items.every((candidate) => candidate.strategy === "fabricate"),
  ).toBe(true);
});

test("资信库摘要的取值按 credential 来源保留，AI 补全仍被拒绝", () => {
  const groups = toDraftCandidates(
    {
      groups: [
        {
          title: "企业资质",
          items: [
            {
              label: "资质名称",
              category: "qualification",
              value: "市政公用工程施工总承包二级",
              sourceKind: "credential",
              sourceNote: "材料 library.certificates 给出已有资质名称。",
              hardRequirement: false,
            },
          ],
        },
      ],
    },
    "placeholder",
    evidence,
  );
  expect(groups[0].items[0]).toMatchObject({
    value: "市政公用工程施工总承包二级",
    sourceKind: "credential",
  });
  expect(groups[0].items[0].blockedReason).toBeUndefined();
});

test("回复校验：格式、超长、条数上限和敏感内容分别拒绝", () => {
  const reply = JSON.stringify({
    groups: [{ title: "服务承诺", items: [{ ...item, value: null }] }],
  });
  expect(checkFactDraftReply(reply, "omit", evidence)).toEqual({
    status: "ready",
    groups: [
      {
        title: "服务承诺",
        items: [
          {
            groupTitle: "服务承诺",
            label: "项目经理",
            category: "person",
            value: null,
            sourceKind: "ai",
            sourceNote: "评分标准要求提供姓名，材料未给出。",
            hardRequirement: false,
            strategy: "omit",
            blockedReason: "人员、资质、业绩、报价和招标硬性要求的承诺不补全。",
          },
        ],
      },
    ],
  });
  expect(checkFactDraftReply("不是 JSON", "omit", evidence)).toEqual({
    status: "invalid_output",
    reason: "schema",
  });
  expect(
    checkFactDraftReply(JSON.stringify({ groups: {} }), "omit", evidence),
  ).toEqual({
    status: "invalid_output",
    reason: "schema",
  });
  expect(
    checkFactDraftReply(
      JSON.stringify({ groups: [], extra: 1 }),
      "omit",
      evidence,
    ),
  ).toEqual({ status: "invalid_output", reason: "schema" });
  expect(
    checkFactDraftReply(
      JSON.stringify({
        groups: Array.from({ length: 13 }, () => ({
          title: "分组",
          items: [],
        })),
      }),
      "omit",
      evidence,
    ),
  ).toEqual({ status: "invalid_output", reason: "limit" });
  expect(
    checkFactDraftReply("x".repeat(256 * 1024 + 1), "omit", evidence),
  ).toEqual({
    status: "invalid_output",
    reason: "size",
  });
  expect(
    checkFactDraftReply(
      JSON.stringify({
        groups: [
          {
            title: "联系方式",
            items: [
              { ...item, value: null, sourceNote: "联系电话：13800138000" },
            ],
          },
        ],
      }),
      "omit",
      evidence,
    ),
  ).toEqual({ status: "invalid_output", reason: "sensitive_output" });
});

test("无目录时材料目录为空，不编造章节", () => {
  const { materialJson } = buildFactDraftMaterial({ ...source, outline: [] });
  expect(JSON.parse(materialJson).outline).toEqual([]);
});

test("依据未就绪时不起草，材料过大时按请求上限拒绝", () => {
  expect(prepareFactDraftRequest({ status: "outline_required" })).toEqual({
    status: "blocked",
    reason: "outline_required",
  });
  expect(prepareFactDraftRequest({ status: "stale" })).toEqual({
    status: "blocked",
    reason: "stale",
  });

  const basis: FactDraftBasis = {
    status: "ready",
    basisKey: "a".repeat(64),
    materialJson: "{}",
    evidence: buildFactDraftMaterial(source).evidence,
    excludedSensitive: 0,
    librarySummary: { company: false, certificates: 0, performances: 0 },
    strategy: "omit",
    analysis: [{ key: "techRequirements", version: 1 }],
  };
  const prepared = prepareFactDraftRequest(basis);
  expect(prepared.status).toBe("ready");
  if (prepared.status !== "ready") return;
  expect(prepared.messages[1]).toEqual({ role: "user", content: "{}" });
  expect(JSON.parse(prepared.requestJson).promptId).toBe("facts.draft:v2");

  expect(
    prepareFactDraftRequest({
      ...basis,
      materialJson: JSON.stringify({ text: "x".repeat(128 * 1024) }),
    }),
  ).toEqual({ status: "blocked", reason: "request_limit" });
});

test("知识别名必须对应原文，同文多处且没有别名时不猜来源", () => {
  const passage = evidence.knowledge[0];
  const input = {
    ...item,
    category: "service" as const,
    label: "巡检频次",
    value: "每日巡检一次",
    sourceKind: "knowledge" as const,
  };
  const groups = toDraftCandidates(
    {
      groups: [
        {
          title: "巡检",
          items: ["knowledge-2", "knowledge-3", "来自资料库"].map(
            (sourceNote) => ({ ...input, sourceNote }),
          ),
        },
      ],
    },
    "placeholder",
    {
      ...evidence,
      knowledge: [passage, { ...passage, documentId: "another" }],
    },
  );
  const [second, unknown, ambiguous] = groups[0].items;
  expect(second.knowledgeRef).toEqual({ documentId: "another", version: 3 });
  expect(unknown.value).toBeNull();
  expect(ambiguous.value).toBeNull();
});

test("回复里的标签和值在不同字段也要拦截", () => {
  const text = JSON.stringify({
    groups: [
      {
        title: "信息",
        items: [{ ...item, label: "联系电话", value: "13900139000" }],
      },
    ],
  });
  expect(checkFactDraftReply(text, "omit", evidence)).toEqual({
    status: "invalid_output",
    reason: "sensitive_output",
  });
});
