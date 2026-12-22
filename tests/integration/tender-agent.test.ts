import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { importSource } from "../../apps/desktop/src/main/modules/ingest/project-sources";
import { convertSource } from "../../apps/desktop/src/main/modules/ingest/source-conversion";
import {
  confirmScope,
  projectScopes,
} from "../../apps/desktop/src/main/modules/project/bid-scopes";
import {
  confirmRange,
  previewRange,
} from "../../apps/desktop/src/main/modules/project/working-range";
import { TenderAgent } from "../../apps/desktop/src/main/modules/analysis/report";
import { analyze } from "../../apps/desktop/src/main/modules/analysis/agent";
import {
  runTechnicalScores,
  technicalScores,
} from "../../apps/desktop/src/main/modules/outline/technical-scores";
import {
  projectOverview,
  runProjectOverview,
} from "../../apps/desktop/src/main/modules/project/project-overview";
import {
  editAnalysisFields,
  saveManualConclusion,
} from "../../apps/desktop/src/main/modules/analysis/analysis-results";
import { withProject } from "../../apps/desktop/src/main/infra/db/project-transaction";
import type { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
const model = {
  apiKey: "fixture-secret",
  model: "test",
  baseUrl: "http://localhost",
  jsonMode: true,
  timeoutMs: 10000,
};
const settings = { select: () => ({ status: "ready" as const, model }) };
const reply = (result: unknown) => ({
  ok: true as const,
  content: JSON.stringify(result),
  elapsedMs: 5,
});
const send: typeof completeText = async (_, messages) => {
  const content = messages[1].content;
  expect(content).not.toMatch(/LOT-A|010-0000000|lot-scores.docx/);
  const { data, task } = JSON.parse(content);
  if (task.startsWith("交叉")) return reply({ findings: [] });
  const idOf = (term: string) =>
    data.find((row: { text: string }) => row.text.includes(term)).id;
  const score = {
    id: idOf("管网维护方案"),
    group: "技术评分",
    label: "管网维护方案",
    points: 12.5,
    quote: "覆盖巡检和应急修复得 12.5 分。",
    action: "说明应急修复措施",
  };
  const overview = {
    id: idOf("每月检查"),
    group: "项目概述",
    label: "工作范围",
    quote: "每月检查管网。",
    action: "纳入月度巡检计划",
  };
  return reply({
    findings: [
      score,
      score,
      { ...score, points: 2 },
      { ...score, quote: "虚构" },
      overview,
      { ...overview, id: 999 },
    ],
  });
};
async function fixture() {
  const root = mkdtempSync(join(tmpdir(), "tender-agent-"));
  const store = new ProjectStore(root);
  const folder = store.projectFolder(store.create("智能解析").id);
  const { sourceId } = await importSource(
    folder,
    resolve("resources/fixtures/lot-scores.docx"),
  );
  await convertSource(folder, sourceId);
  const options = projectScopes(folder);
  confirmScope(folder, options.revision, options.candidates[1].id);
  const scope = confirmRange(folder, previewRange(folder).token);
  return {
    folder,
    scope,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}
test("限定标段、核实分值和引用，采纳只追加并保护人工结果", async () => {
  const { folder, scope, cleanup } = await fixture();
  try {
    const agent = new TenderAgent(settings, send);
    runProjectOverview(folder, scope);
    editAnalysisFields(folder, "projectOverview", {
      scopeVersion: scope,
      resultVersion: 1,
      values: ["人工范围"],
    });
    await agent.run(folder, scope, "r");
    const report = agent.state(folder, scope).report!;
    expect(report).toMatchObject({ calls: 2, rejected: 3, excluded: 2 });
    expect(report.findings.map((f) => f.group)).toEqual([
      "技术评分",
      "项目概述",
    ]);
    expect(technicalScores(folder).result).toBeNull();
    const request = {
      scope,
      reportId: report.id,
      index: 0,
      status: "已采纳" as const,
      resultVersion: 0,
    };
    agent.review(folder, request);
    expect(technicalScores(folder).result?.items[0]).toMatchObject({
      points: 12.5,
      row: 2,
    });
    expect(() =>
      agent.review(folder, { ...request, resultVersion: 1 }),
    ).toThrow("已存在");
    expect(() =>
      agent.review(folder, { ...request, index: 1, resultVersion: 1 }),
    ).toThrow("版本");
    agent.review(folder, { ...request, index: 1, resultVersion: 2 });
    expect(projectOverview(folder).result?.clauses.map((c) => c.text)).toEqual([
      "人工范围",
      "每月检查管网。",
    ]);
    expect(() => runProjectOverview(folder, scope)).toThrow("人工");
    await agent.run(folder, scope, "r");
    expect(
      agent.state(folder, scope).report?.findings.map((f) => f.status),
    ).toEqual(["已采纳", "已采纳"]);
    expect(() => agent.review(folder, request)).toThrow("清单");
  } finally {
    cleanup();
  }
});
test("失败、取消和范围变更均不发布，人工结论不可覆盖", async () => {
  const { folder, scope, cleanup } = await fixture();
  try {
    const agent = new TenderAgent(settings, send);
    await agent.run(folder, scope, "r");
    const report = agent.state(folder, scope).report!;
    saveManualConclusion(folder, {
      scopeVersion: scope,
      resultVersion: 0,
      key: "projectOverview",
      state: "not_applicable",
      reason: "人工核实",
    });
    expect(() =>
      agent.review(folder, {
        reportId: report.id,
        index: 1,
        status: "已采纳",
        resultVersion: 1,
        scope,
      }),
    ).toThrow("人工结论");
    const invalid = new TenderAgent(settings, async () => reply({}));
    await expect(invalid.run(folder, scope, "r")).rejects.toThrow("有效");
    const task = agent.run(folder, scope, "r");
    const second = agent.run(folder, scope, "r");
    agent.cancel(folder, scope);
    await Promise.all([
      expect(task).rejects.toThrow("停止"),
      expect(second).rejects.toThrow("运行"),
    ]);
    expect(agent.state(folder, scope).report?.id).toBe(report.id);
    const stale = agent.run(folder, scope, "r");
    withProject(folder, (db) =>
      db.exec("UPDATE step_state SET status='stale' WHERE step_key='import'"),
    );
    await expect(stale).rejects.toThrow("变化");
    expect(agent.state(folder, scope).report).toBeNull();
  } finally {
    cleanup();
  }
});
test("模型按需跨段查阅，只接受已展示的证据，普通要求不得直接判为否决", async () => {
  const copy = {
    name: "test",
    revision: "r",
    scopeId: "s",
    addendumDecisions: [],
    files: [
      {
        id: "f",
        generation: 1,
        name: "a",
        blocks: [
          "另见附表",
          "甲".repeat(3900),
          "乙".repeat(3900),
          "附表：提供方案",
        ].map((text, ordinal) => ({
          text,
          ordinal,
          kind: "paragraph" as const,
        })),
      },
    ],
  };
  let calls = 0;
  const candidate = {
    id: 4,
    quote: "提供方案",
    label: "提交方案",
    group: "否决风险",
    action: "附上方案",
  };
  const result = await analyze(
    copy,
    1,
    model,
    new AbortController().signal,
    async (_, messages) => {
      calls++;
      if (calls === 1) return reply({ search: "附表", findings: [candidate] });
      if (calls === 2)
        expect(JSON.parse(messages[1].content).data.related[0].id).toBe(4);
      return reply({ findings: [candidate] });
    },
  );
  expect(result).toMatchObject({
    calls: 3,
    rejected: 1,
    findings: [{ group: "疑点" }],
  });
});

test("复核看到整张评分表，超时后重用成功分段且完成后清除断点", async () => {
  const { folder, scope, cleanup } = await fixture();
  try {
    let calls = 0;
    const agent = new TenderAgent(settings, async (...args) => {
      calls++;
      const { task, data } = JSON.parse(args[1][1].content);
      if (task.startsWith("交叉")) {
        expect(JSON.stringify(data)).toContain("管网维护方案");
        if (calls === 2)
          return { ok: false, reason: "timeout", elapsedMs: 10000 };
      }
      return send(...args);
    });
    await expect(agent.run(folder, scope, "r")).rejects.toThrow("超时");
    expect(agent.state(folder, scope).report).toBeNull();
    await agent.run(folder, scope, "r");
    expect(agent.state(folder, scope).report).toMatchObject({
      calls: 1,
      reused: 1,
    });
    await agent.run(folder, scope, "r");
    expect(agent.state(folder, scope).report).toMatchObject({
      calls: 2,
      reused: 0,
    });
  } finally {
    cleanup();
  }
});

test("盖章要求不扩写成骑缝章，复核换标题不重复，评分行不能被表头割裂", async () => {
  const quote = "投标文件未盖公章的，按无效投标处理。";
  const copy = {
    scopeId: "s",
    name: "合成测试",
    revision: "r",
    addendumDecisions: [],
    files: [
      {
        name: "测试",
        id: "f",
        generation: 1,
        blocks: [
          { kind: "paragraph" as const, text: quote, ordinal: 1 },
          {
            kind: "table" as const,
            text: "",
            ordinal: 2,
            rows: [
              ["技术评分项", "分值", "评分标准"],
              [
                "巡检方案",
                "8分",
                "组织、进度、质量、应急每缺一项扣2分，扣完为止。",
              ],
            ],
          },
        ],
      },
    ],
  };
  const risk = {
    id: 1,
    label: "盖章要求",
    quote,
    action: "副本和骑缝均须加盖",
    group: "否决风险",
  };
  const score = {
    id: 3,
    label: "巡检方案",
    quote: "组织、进度、质量、应急每缺一项扣2分，扣完为止。",
    action: "逐项展开",
    group: "技术评分",
    points: 8,
  };
  const result = await analyze(
    copy,
    1,
    model,
    new AbortController().signal,
    async (_, messages) => {
      const { task, data } = JSON.parse(messages[1].content);
      if (task.startsWith("交叉")) {
        expect(data.map((e: { id: number }) => e.id)).toEqual([1, 2, 3]);
        return reply({
          findings: [
            { ...risk, label: "没盖章无效", quote: quote.slice(0, -1) },
          ],
        });
      }
      return reply({ findings: [risk, score] });
    },
  );
  expect(result.findings).toHaveLength(2);
  expect(result.findings[0].action).not.toMatch(/副本|骑缝/);
  expect(result.findings[1]).toMatchObject({ points: 8, row: 2 });
});

function denseCopy(texts: string[]) {
  return {
    scopeId: "s",
    name: "合成",
    revision: "r",
    addendumDecisions: [],
    files: [
      {
        name: "模拟",
        id: "f",
        generation: 1,
        blocks: texts.map((text, ordinal) => ({
          kind: "paragraph" as const,
          text,
          ordinal,
        })),
      },
    ],
  };
}
const flashX = { ...model, model: "glm-5.3-flashx", timeoutMs: 60000 };
const truncated = { ok: false, reason: "incomplete", elapsedMs: 12 } as const;
type Line = { id: number; text: string };
function findingsFor(rows: Line[]) {
  return reply({
    findings: rows.map(({ id, text }) => ({
      id,
      quote: text,
      label: "终端",
      group: "采购需求",
      action: "提供设备",
    })),
  });
}

test("FlashX 解析截断后逐层拆分，续跑跳过已拆的大段和已完成的小段", async () => {
  const copy = denseCopy(["设备甲", "设备乙", "设备丙", "设备丁"]);
  const requests: number[][] = [];
  const checkpoint = new Map();
  let fail = true;
  const run = () =>
    analyze(
      copy,
      1,
      flashX,
      new AbortController().signal,
      async (config, messages, limit) => {
        expect(config).toMatchObject({
          timeoutMs: 180000,
          reasoningEffort: "low",
        });
        expect(limit).toBe(32768);
        const rows: Line[] = JSON.parse(messages[1].content).data;
        requests.push(rows.map((r) => r.id));
        if (rows.length > 1) return truncated;
        if (fail && rows[0].id === 2)
          return { ok: false, reason: "timeout", elapsedMs: 5 };
        return findingsFor(rows);
      },
      undefined,
      checkpoint,
    );
  await expect(run()).rejects.toThrow("超时");
  fail = false;
  const result = await run();
  expect(requests).toEqual([
    [1, 2, 3, 4],
    [1, 2],
    [1],
    [2],
    [2],
    [3, 4],
    [3],
    [4],
  ]);
  expect(result.findings.map((f) => f.quote)).toEqual([
    "设备甲",
    "设备乙",
    "设备丙",
    "设备丁",
  ]);
  expect(result).toMatchObject({ calls: 4, reused: 1 });
  expect(flashX.timeoutMs).toBe(60000);
});

test("交叉复核截断只拆复核，逐段核实证据并提示跨组复核", async () => {
  const result = await analyze(
    denseCopy(["甲无效", "乙无效"]),
    1,
    model,
    new AbortController().signal,
    async (config, messages) => {
      expect(config.reasoningEffort).toBe("low");
      const { task, data } = JSON.parse(messages[1].content);
      if (!task.startsWith("交叉")) return reply({ findings: [] });
      if (data.length > 1) return truncated;
      return reply({
        findings: [
          {
            id: data[0].id,
            quote: data[0].text,
            label: "无效",
            group: "否决风险",
            action: "核对",
          },
        ],
      });
    },
  );
  expect(result.calls).toBe(4);
  expect(result.findings).toHaveLength(2);
  expect(result.warnings.join()).toContain("分组复核");
});

test.each([
  ["content_filter", [32768], "内容过滤"],
  ["incomplete", [32768], "输出长度上限"],
] as const)(
  "单行无法继续拆分时遇到 %s 停止",
  async (reason, expected, message) => {
    const limits: number[] = [];
    await expect(
      analyze(
        denseCopy(["设备甲"]),
        1,
        flashX,
        new AbortController().signal,
        async (_, __, limit) => {
          limits.push(limit);
          return { ok: false, reason, elapsedMs: 5 };
        },
      ),
    ).rejects.toThrow(message);
    expect(limits).toEqual(expected);
  },
);

test("清单不是规定 JSON 时同一段最多再问两次，第三次合格则继续", async () => {
  let tries = 0;
  const extras: string[] = [];
  const result = await analyze(
    denseCopy(["每月检查管网。"]),
    1,
    model,
    new AbortController().signal,
    async (_, messages) => {
      const { task, data } = JSON.parse(messages[1].content);
      if (task.startsWith("交叉")) return reply({ findings: [] });
      tries++;
      extras.push(messages[2]?.content ?? "");
      if (tries < 3) return { ok: true, content: "先看这段材料", elapsedMs: 1 };
      return findingsFor(data);
    },
  );
  expect(tries).toBe(3);
  expect(extras).toEqual([
    "",
    expect.stringContaining("有效 JSON"),
    expect.stringContaining("有效 JSON"),
  ]);
  expect(result.findings).toHaveLength(1);
  expect(result.calls).toBe(3);
});

test("三次仍得不到清单则停止，不把非结构化回复当空结果", async () => {
  let calls = 0;
  await expect(
    analyze(
      denseCopy(["每月检查管网。"]),
      1,
      model,
      new AbortController().signal,
      async () => {
        calls++;
        return { ok: true, content: "{}", elapsedMs: 1 };
      },
    ),
  ).rejects.toThrow("有效");
  expect(calls).toBe(3);
});

test("追查关联条款截断后保留原段，拆分关联行并分别校验", async () => {
  const copy = denseCopy([
    "甲".repeat(3900),
    "乙".repeat(3900),
    "附表设备一",
    "附表设备二",
  ]);
  const related: number[][] = [];
  const result = await analyze(
    copy,
    1,
    model,
    new AbortController().signal,
    async (_, messages) => {
      const { task, data } = JSON.parse(messages[1].content);
      if (task.startsWith("逐项"))
        return reply({
          findings: [],
          search: data[0].id === 1 ? "附表" : undefined,
        });
      expect(data.original.map((r: Line) => r.id)).toEqual([1]);
      related.push(data.related.map((r: Line) => r.id));
      if (data.related.length > 1) return truncated;
      return findingsFor(data.related);
    },
  );
  expect(related).toEqual([[3, 4], [3], [4]]);
  expect(result.findings.map((f) => f.quote)).toEqual([
    "附表设备一",
    "附表设备二",
  ]);
});

test("自动核对评分并补入概述，重复解析不重复追加，撤销后不再自动补回", async () => {
  const { folder, scope, cleanup } = await fixture();
  try {
    runTechnicalScores(folder, scope);
    runProjectOverview(folder, scope);
    const agent = new TenderAgent(settings, send);
    await agent.run(folder, scope, "r");
    await agent.run(folder, scope, "r");
    const report = agent.state(folder, scope).report!;
    expect(report.findings.map((f) => f.automatic)).toEqual([
      "已匹配",
      "已补入",
    ]);
    expect(technicalScores(folder).result?.version).toBe(1);
    expect(projectOverview(folder).result).toMatchObject({
      version: 2,
      userEdited: false,
      clauses: [
        { text: "本标段负责城区管网维护。" },
        { text: "每月检查管网。" },
      ],
    });
    const request = {
      scope,
      index: 1,
      status: "撤销补入" as const,
      reportId: report.id,
      resultVersion: 2,
    };
    expect(() =>
      agent.review(folder, { ...request, resultVersion: 1 }),
    ).toThrow("版本");
    agent.review(folder, request);
    await agent.run(folder, scope, "r");
    expect(projectOverview(folder).result?.clauses).toHaveLength(1);
    expect(agent.state(folder, scope).report?.findings[1].status).toBe(
      "待核对",
    );
    const scores = technicalScores(folder).result!;
    const item = scores.items[0];
    editAnalysisFields(folder, "techRequirements", {
      scopeVersion: scope,
      resultVersion: 1,
      values: [
        item.name,
        "13",
        item.criterion,
        ...scores.rules.map((r) => r.text),
      ],
    });
    expect(agent.state(folder, scope).report?.findings[0].status).toBe(
      "待核对",
    );
    expect(technicalScores(folder).warnings?.join()).toContain(
      "原表合计 12.5 分",
    );
  } finally {
    cleanup();
  }
});
test("自动补入后人工修改的内容不能被原报告撤销", async () => {
  const { folder, scope, cleanup } = await fixture();
  try {
    runProjectOverview(folder, scope);
    const agent = new TenderAgent(settings, send);
    await agent.run(folder, scope, "r");
    const report = agent.state(folder, scope).report!;
    editAnalysisFields(folder, "projectOverview", {
      scopeVersion: scope,
      resultVersion: 2,
      values: ["人工概述", "人工改写"],
    });
    expect(() =>
      agent.review(folder, {
        scope,
        index: 1,
        status: "撤销补入",
        reportId: report.id,
        resultVersion: 3,
      }),
    ).toThrow("修改");
    expect(agent.state(folder, scope).report?.findings[1].status).toBe(
      "待核对",
    );
    await agent.run(folder, scope, "r");
    expect(projectOverview(folder).result?.clauses.map((c) => c.text)).toEqual([
      "人工概述",
      "人工改写",
    ]);
  } finally {
    cleanup();
  }
});
