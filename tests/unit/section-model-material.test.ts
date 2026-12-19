import { responseTokenBudget } from "../../apps/desktop/src/main/modules/writing/response-table";
import {
  prepareSectionModelPreview,
  checkSectionModelReply,
} from "../../apps/desktop/src/main/modules/writing/section-model-preview";
import { expect, test } from "vitest";
import type { SectionGenerationInput } from "../../apps/desktop/src/main/modules/writing/section-generation-input";
import { prepareSectionModelMaterial } from "../../apps/desktop/src/main/modules/writing/section-model-material";

function input(
  focus = "突出可核对的实施步骤",
): Extract<SectionGenerationInput, { status: "ready" }> {
  const source = {
    fileId: "local-file-id",
    generation: 1,
    ordinal: 2,
    label: "不对外公开的文件名",
  };
  return {
    status: "ready",
    inputKey: "input-one",
    evidence: {
      status: "ready",
      basisKey: "basis-one",
      chapter: { id: "local-chapter-id", title: "巡检方案" },
      versions: {
        scope: 1,
        analysis: "analysis-one",
        outlineConfirmation: "outline-one",
        servicePeriodConfirmation: "period-one",
        technicalScores: 1,
        servicePeriodAnalysis: 1,
      },
      servicePeriod: { value: "12 个月", source },
      scores: [],
    },
    plan: {
      id: "local-plan-id",
      fields: {
        focus,
        targetWords: 500,
        knowledgeIds: [],
        wantsTable: false,
        wantsImage: true,
        figureMethods: ["mermaid"],
        figureQuota: 1,
      },
    },
    excerpts: [
      { kind: "service_period", text: "12 个月", source, truncated: true },
    ],
    facts: [],
    knowledge: [],
    knowledgeSkipped: [],
    neighbors: [],
  };
}

test("相邻章节提要只带编号、标题和首段，没有邻居时不出现", () => {
  const empty = prepareSectionModelMaterial(input());
  if (empty.status !== "ready") throw new Error("材料应可准备");
  expect(empty.data.neighbors).toBeUndefined();

  const withNeighbors = input();
  withNeighbors.neighbors = [
    {
      position: "previous",
      number: "1.1",
      title: "项目理解",
      excerpt: "本项目为城市道路照明改造。",
    },
    {
      position: "next",
      number: "1.3",
      title: "质量保证",
      excerpt: "巡检记录由复核人核对后归档。",
      truncated: true,
    },
  ];
  const prepared = prepareSectionModelMaterial(withNeighbors);
  if (prepared.status !== "ready") throw new Error("材料应可准备");
  expect(prepared.data.neighbors).toEqual([
    {
      position: "previous",
      number: "1.1",
      title: "项目理解",
      excerpt: "本项目为城市道路照明改造。",
    },
    {
      position: "next",
      number: "1.3",
      title: "质量保证",
      excerpt: "巡检记录由复核人核对后归档。",
      truncated: true,
    },
  ]);
  expect(prepared.data.version).toBe("section-model-material:v5");
  // 相邻节变化不进指纹：否则每写一节都会让其它节的候选失效。
  expect(prepared.inputKey).toBe(empty.inputKey);
  expect(prepared.reviewKey).not.toBe(empty.reviewKey);
});

test("事实只以材料内编号进入材料，条目编号和版本留在本机", () => {
  const data = input();
  data.facts = [
    {
      id: "local-fact-id",
      groupTitle: "服务承诺",
      label: "响应时间",
      value: "接到通知后 2 小时内到场",
      version: 3,
    },
  ];
  const material = prepareSectionModelMaterial(data);
  if (material.status !== "ready") throw new Error("样本应可准备材料");
  expect(JSON.parse(material.materialJson).facts).toEqual([
    {
      id: "fact-1",
      groupTitle: "服务承诺",
      label: "响应时间",
      value: "接到通知后 2 小时内到场",
    },
  ]);
  expect(material.materialJson).not.toMatch(/local-fact-id/);
  expect(material.factRefs).toEqual([
    { id: "fact-1", ref: { factId: "local-fact-id", version: 3 } },
  ]);
  expect(
    prepareSectionModelMaterial({
      ...data,
      facts: [{ ...data.facts[0], value: "接到通知后 4 小时内到场" }],
    }),
  ).toMatchObject({
    status: "ready",
    reviewKey: expect.not.stringMatching(material.reviewKey),
  });
});

test("知识只以材料内编号进入材料，文档编号和版号留在本机", () => {
  const data = input();
  data.knowledge = [
    {
      documentId: "local-document-id",
      documentVersion: 7,
      documentTitle: "巡检作业指导书",
      heading: "巡检频次",
      text: "每日巡检一次，每周汇总。",
      location: "第 3 段",
    },
  ];
  const material = prepareSectionModelMaterial(data);
  if (material.status !== "ready") throw new Error("样本应可准备材料");
  expect(JSON.parse(material.materialJson).knowledge).toEqual([
    {
      id: "knowledge-1",
      documentTitle: "巡检作业指导书",
      heading: "巡检频次",
      text: "每日巡检一次，每周汇总。",
    },
  ]);
  expect(material.materialJson).not.toMatch(/local-document-id|第 3 段/);
  expect(material.knowledgeRefs).toEqual([
    {
      id: "knowledge-1",
      ref: { documentId: "local-document-id", version: 7 },
    },
  ]);
});

test("计划没有引用知识时材料结构与旧版一致", () => {
  const material = prepareSectionModelMaterial(input());
  if (material.status !== "ready") throw new Error("样本应可准备材料");
  expect(JSON.parse(material.materialJson)).not.toHaveProperty("knowledge");
  expect(material.knowledgeRefs).toEqual([]);
});

test("待核对的材料文本与本机出处分开，指纹绑定材料和依据", () => {
  const data = input('参考值："每月"，保留原换行\n不得编造期限');
  const material = prepareSectionModelMaterial(data);
  if (material.status !== "ready") throw new Error("样本应可准备材料");
  expect(material.materialJson).not.toMatch(/local-|不对外公开/);
  expect(JSON.parse(material.materialJson).plan).toEqual({
    focus: data.plan.fields.focus,
    targetWords: 500,
    wantsTable: false,
    wantsImage: true,
    figureMethods: ["mermaid"],
    figureQuota: 1,
  });
  expect(JSON.parse(material.materialJson).excerpts[0].truncated).toBe(true);
  expect(material.sources[0]?.source.label).toBe("不对外公开的文件名");
  expect(prepareSectionModelMaterial(data)).toEqual(material);
  for (const candidate of [
    { ...data, inputKey: "input-two" },
    input("修改写作重点"),
  ]) {
    expect(prepareSectionModelMaterial(candidate)).toMatchObject({
      status: "ready",
      reviewKey: expect.not.stringMatching(material.reviewKey),
    });
  }
});

test("出处无对应项或不属于本节时不返回任何材料", () => {
  const data = input();
  const [excerpt] = data.excerpts;
  for (const excerpts of [
    [],
    [excerpt, excerpt],
    [excerpt, { ...excerpt, source: { ...excerpt.source, ordinal: 3 } }],
    [{ ...excerpt, kind: "technical_criterion" as const }],
  ]) {
    expect(prepareSectionModelMaterial({ ...data, excerpts })).toEqual({
      status: "source_excerpt_unavailable",
    });
  }
});

test("按整个序列化 UTF-8 计量；超限不截断或退回部分材料", () => {
  const large = input("中".repeat(25_000));
  const baseline = prepareSectionModelMaterial(input(""));
  if (baseline.status !== "ready") throw new Error("样本应可准备材料");
  const room = 64 * 1024 - baseline.materialBytes;
  expect(prepareSectionModelMaterial(input("a".repeat(room)))).toMatchObject({
    status: "ready",
    materialBytes: 64 * 1024,
  });
  for (const data of [large, input("a".repeat(room + 1))]) {
    expect(prepareSectionModelMaterial(data)).toEqual({
      status: "material_limit",
    });
  }
});

test.each([
  "身份证号：90000000000000000X",
  "联系电话：＋８６（０１０）００００００００",
  "联系方式：138 0000 0000",
  "手机号：\r\n１３８００００００００",
  "电子邮箱\n：\nplaceholder@example.invalid",
  "邮箱: placeholder@example.invalid",
  "银行账号：0000 0000 0000 0000",
  "净利润：-8.54 万元",
])("明确标注的敏感值只返回阻断状态，不回显或准备部分材料（%#）", (text) => {
  const saved = input(text);
  const excerpt = input();
  excerpt.excerpts[0].text = text;
  const fact = input();
  fact.facts = [
    {
      id: "local-fact-id",
      groupTitle: "资质",
      label: "标注项",
      value: text,
      version: 1,
    },
  ];
  for (const candidate of [saved, excerpt, fact]) {
    expect(prepareSectionModelMaterial(candidate)).toEqual({
      status: "sensitive_material",
    });
  }
  expect(saved.plan.fields.focus).toBe(text);
  expect(excerpt.excerpts[0].text).toBe(text);
  expect(fact.facts[0].value).toBe(text);
});

test("项目编号、期限、分值和普通报价不被当成敏感值", () => {
  const text =
    "项目编号：ZB-2026-001；服务期限：365 日；总价上限：100 万元；满分：13.25；电话：待填；护照号：待核对。";
  const result = prepareSectionModelMaterial(input(text));
  expect(result).toMatchObject({
    status: "ready",
    data: { plan: { focus: text } },
  });
});

test.each([
  { documentTitle: "联系电话：13800000000" },
  { heading: "银行账号：0000000000000000" },
  { text: "电子邮箱：sample@example.invalid" },
  { heading: "身份证号：", text: "90000000000000000X" },
  { heading: "联系电话", text: "13900139000" },
  { text: "| 联系方式 | 13900139000 |" },
  { text: "营业收入\t400 万元" },
])("知识的标题、小标题和正文都通过发送前检查（%#）", (fields) => {
  const data = input();
  data.knowledge = [
    {
      documentId: "local-document-id",
      documentVersion: 1,
      documentTitle: "巡检指南",
      heading: null,
      text: "每日巡检一次。",
      location: "第 1 行",
      ...fields,
    },
  ];
  expect(prepareSectionModelMaterial(data)).toEqual({
    status: "sensitive_material",
  });
});

test("逐项响应仅采用有效关联，既不让模型改写要求也不允许它省略行", () => {
  const data = input();
  data.responseColumns = [
    "采购包",
    "品目号",
    "技术和服务要求",
    "投标响应",
    "是否偏离及说明",
  ];
  data.plan.fields.wantsTable = true;
  data.facts = [
    {
      id: "f",
      label: "培训",
      value: "提供培训 | 记录",
      groupTitle: "服务",
      version: 2,
    },
    { id: "pack", label: "采购包", value: "3", groupTitle: "项目", version: 1 },
  ];
  for (const [i, text] of ["【评审项1】培训", "【▲评审项1】巡检"].entries())
    data.excerpts.push({
      kind: "technical_requirement",
      source: { ...data.excerpts[0].source, ordinal: 10 + i },
      text,
      truncated: false,
    });
  const material = prepareSectionModelMaterial(data);
  const preview = prepareSectionModelPreview(material);
  if (preview.status !== "ready") throw new Error(preview.reason);
  expect(preview.requestJson).not.toContain("local-file-id");
  const check = (value: unknown) =>
    checkSectionModelReply("id", preview, JSON.stringify(value));
  if (!preview.response) throw Error("缺少响应材料");
  expect(responseTokenBudget(preview.response)).toBeGreaterThan(4096);
  expect(
    responseTokenBudget({
      ...preview.response,
      facts: Array(300).fill(preview.response.facts[0]),
    }),
  ).toBe(16000);
  const pair = { sourceId: "source-2", factId: "fact-1", check: "scope" };
  const action = {
    sourceId: "source-3",
    action: "安排巡检并按设备留存巡检记录",
  };
  const planned = check({
    matches: [pair],
    plans: [action, { sourceId: pair.sourceId, action: "组织培训" }],
  });
  if (planned.status !== "ready") throw Error("缺少响应草案");
  expect(planned.markdown).toContain(
    "我方拟组织培训。【待复核：确认实施方案】 依据「培训」",
  );
  expect(planned.markdown).toContain(
    "我方拟安排巡检并按设备留存巡检记录。【待复核：确认实施方案】",
  );
  expect(planned.facts).toHaveLength(2);
  for (const plans of [
    [action, action],
    [{ ...action, sourceId: "source-1" }],
  ]) {
    expect(check({ matches: [], plans }).status).toBe("invalid_output");
  }
  for (const text of ["已提供证明", "无偏离", "配置20台设备", "具备全部资质"]) {
    const invalid = check({
      matches: [],
      plans: [{ ...action, action: text }],
    });
    if (invalid.status !== "ready") throw Error("应保留表格");
    expect(invalid.markdown).not.toContain(text);
  }
  const result = check({ matches: [pair] });
  if (result.status !== "ready") throw new Error(result.reason);
  expect(result.facts).toEqual([
    { factId: "pack", version: 1 },
    { factId: "f", version: 2 },
  ]);
  expect(result.citations.map((s) => s.source.ordinal)).toEqual([10, 11]);
  expect(result.markdown).toContain(
    "| 3 | 【待填写】 | 【评审项1】培训 | 依据「培训」：提供培训 ｜ 记录【待复核：核对覆盖范围】 | 【待复核】 |",
  );
  expect(result.markdown).toContain(
    "| 【▲评审项1】巡检 | 【待填写】 | 【待复核】 |",
  );
  for (const matches of [
    [pair, pair],
    [{ ...pair, check: "无偏离" }],
    [{ sourceId: pair.sourceId, factId: pair.factId }],
    [{ ...pair, sourceId: "source-1" }],
    [{ ...pair, factId: "unknown" }],
    [{ ...pair, factId: "fact-2" }],
    [{ ...pair, body: "无偏离" }],
  ]) {
    expect(check({ matches }).status).toBe("invalid_output");
  }
  expect(check({ matches: [] }).status).toBe("ready");
  preview.response.facts[0].value =
    "【待复核】（模拟）拟提供培训，时间尚未确认。";
  const proposal = check({ matches: [{ ...pair, check: "schedule" }] });
  if (proposal.status !== "ready") throw Error("缺少拟议安排");
  expect(proposal.markdown).toContain(
    "拟议安排「培训」：（模拟）拟提供培训，时间尚未确认。【待复核：确认人员安排】",
  );
  const registration = preview.response.facts[0];
  registration.label = "软件著作权 · 培训系统";
  registration.value =
    "【待复核】（模拟）登记名称：培训系统；【待复核：核对原件】";
  const mismatch = check({ matches: [pair] });
  if (mismatch.status !== "ready") throw Error("缺少响应表");
  expect(mismatch.markdown).not.toContain("培训系统");
  expect(mismatch.facts).toEqual([{ factId: "pack", version: 1 }]);
  preview.response.excerpts[1].text = "【评审项1】提供软件著作权证明";
  const evidence = check({ matches: [pair] });
  if (evidence.status !== "ready") throw Error("缺少登记材料");
  expect(evidence.markdown).toContain(
    "（模拟）登记材料「软件著作权 · 培训系统」【待复核：核对证明原件】",
  );
  data.excerpts[1].text = "联系电话：13800000000";
  expect(prepareSectionModelMaterial(data)).toEqual({
    status: "sensitive_material",
  });
});

test("大表优先保留项目通用项和本章匹配项，别名仍指向选中的实际事实", () => {
  const data = input();
  data.facts = Array.from({ length: 40 }, (_, index) => ({
    id: "local-" + index,
    label:
      index === 39 ? "巡检频率" : index === 38 ? "项目编号" : "设备" + index,
    groupTitle: "履约",
    value: "值" + index,
    version: 1,
  }));
  const result = prepareSectionModelMaterial(data);
  if (result.status !== "ready") throw new Error("应准备成功");
  const full = prepareSectionModelMaterial(data, { preserveAllFacts: true });
  if (full.status !== "ready") throw new Error("完整材料应可准备");
  expect(full.data.facts).toHaveLength(40);
  expect(result.data.facts).toHaveLength(24);
  expect(result.data.facts.slice(-2).map((f) => f.label)).toEqual([
    "项目编号",
    "巡检频率",
  ]);
  expect(result.factRefs.at(-1)).toEqual({
    id: "fact-24",
    ref: { factId: "local-39", version: 1 },
  });
});
