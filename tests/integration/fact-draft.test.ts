import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  FACT_PLACEHOLDER,
  technicalAnalysisKeys,
  type AnalysisConfirmation,
} from "@chengtou/contracts";
import { expect, test, vi } from "vitest";
import {
  confirmAnalysis,
  editProjectInfo,
  readAnalysis,
} from "../../apps/desktop/src/main/modules/analysis/analysis-results";
import type { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
import { adoptFactDraft } from "../../apps/desktop/src/main/modules/facts/fact-draft-adopt";
import { readFactDraftBasis } from "../../apps/desktop/src/main/modules/facts/fact-draft-basis";
import { FactDraftRunner } from "../../apps/desktop/src/main/modules/facts/fact-draft-runner";
import {
  readFactSheet,
  saveFactSheet,
} from "../../apps/desktop/src/main/modules/facts/fact-sheet";
import { dismissFinishedTasks } from "../../apps/desktop/src/main/modules/writing/dismiss-finished-tasks";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import {
  deferred,
  prepareWritingProject,
  type Completion,
} from "./support/writing-project";

function candidate(overrides: Record<string, unknown> = {}) {
  return {
    label: "响应时间",
    category: "service",
    value: "接到通知后 2 小时内到场",
    sourceKind: "tender",
    sourceNote: "服务要求条款给出响应时间。",
    hardRequirement: false,
    ...overrides,
  };
}

function draftReply(groups: unknown[]): Completion {
  return {
    ok: true,
    content: JSON.stringify({ groups }),
    elapsedMs: 12,
    usage: { inputTokens: 10, outputTokens: 20 },
  };
}

function seedSheet(folder: string) {
  return saveFactSheet(folder, {
    expectedVersion: 0,
    defaultStrategy: "placeholder",
    groups: [{ id: "g-service", title: "服务承诺" }],
    items: [
      {
        id: "f-period",
        groupId: "g-service",
        label: "服务期限",
        value: "自合同签订之日起 12 个月",
        valueStrategy: "inherit",
        sourceKind: "tender",
        sourceRef: { note: "服务期限条款" },
      },
      {
        id: "f-warranty",
        groupId: "g-service",
        label: "质保期",
        value: FACT_PLACEHOLDER,
        valueStrategy: "inherit",
        sourceKind: "tender",
        sourceRef: { note: "质保条款" },
      },
    ],
  });
}

function draftingReply(): Completion {
  return draftReply([
    {
      title: "服务承诺",
      items: [
        candidate({ label: "服务期限", value: "24 个月" }),
        candidate({ label: "质保期", value: "不少于 2 年" }),
        candidate(),
      ],
    },
    {
      title: "人员配置",
      items: [
        candidate({
          label: "项目经理",
          category: "person",
          sourceKind: "ai",
          value: "张伟",
          sourceNote: "评分标准要求提供姓名，材料未给出。",
        }),
      ],
    },
  ]);
}

test("起草候选须人工采用：新增条目、补全缺值，已有取值不被覆盖", async () => {
  const project = await prepareWritingProject();
  try {
    expect(seedSheet(project.folder).status).toBe("saved");
    const send = vi
      .fn<typeof completeText>()
      .mockResolvedValue(draftingReply());
    const runner = new FactDraftRunner(project.config, send);

    const before = runner.read(project.folder);
    expect(before.findings).toBe("none");
    expect(before.latest).toBeNull();
    expect(before.draft).toBeUndefined();
    expect(before.basisKey).toMatch(/^[a-f0-9]{64}$/);

    const result = await runner.run(project.folder, {
      runId: randomUUID(),
      reviewKey: before.basisKey!,
      settingsRevision: project.settingsRevision,
    });
    expect(result).toMatchObject({
      status: "stored",
      run: { status: "completed", model: "test-model" },
    });
    // 材料只含招标要求与目录，不含事实表内容，也不含凭据。
    const material = send.mock.calls[0][1][1].content;
    expect(material).toContain("服务期限");
    expect(material).not.toContain("自合同签订之日起 12 个月");
    expect(material).not.toContain("development-key");

    const state = runner.read(project.folder);
    expect(state.findings).toBe("current");
    expect(state.draft?.groups.map(({ title }) => title)).toEqual([
      "服务承诺",
      "人员配置",
    ]);
    const blocked = state.draft!.groups[1].items[0];
    expect(blocked.value).toBeNull();
    expect(blocked.blockedReason).toBeTruthy();

    const one = adoptFactDraft(project.folder, {
      runId: state.draft!.runId,
      expectedVersion: 1,
      items: [{ groupTitle: "服务承诺", label: "质保期" }],
    });
    expect(one).toMatchObject({
      status: "adopted",
      added: 0,
      filled: 1,
      skipped: 0,
    });
    expect(readFactSheet(project.folder).version).toBe(2);

    const all = adoptFactDraft(project.folder, {
      runId: state.draft!.runId,
      expectedVersion: 2,
    });
    expect(all).toMatchObject({
      status: "adopted",
      added: 2,
      filled: 0,
      skipped: 2,
    });

    const sheet = readFactSheet(project.folder);
    expect(sheet.version).toBe(3);
    expect(sheet.groups.map(({ title }) => title)).toEqual([
      "服务承诺",
      "人员配置",
    ]);
    expect(
      sheet.items.map(({ label, value, sourceKind, sourceRef }) => ({
        label,
        value,
        sourceKind,
        note: sourceRef.note,
      })),
    ).toEqual([
      {
        label: "服务期限",
        value: "自合同签订之日起 12 个月",
        sourceKind: "tender",
        note: "服务期限条款",
      },
      {
        label: "质保期",
        value: "不少于 2 年",
        sourceKind: "tender",
        note: "服务要求条款给出响应时间。",
      },
      {
        label: "响应时间",
        value: "接到通知后 2 小时内到场",
        sourceKind: "tender",
        note: "服务要求条款给出响应时间。",
      },
      {
        label: "项目经理",
        value: FACT_PLACEHOLDER,
        sourceKind: "ai",
        note: "评分标准要求提供姓名，材料未给出。",
      },
    ]);

    // 候选已全部落地，再次采用不改动事实表。
    const again = adoptFactDraft(project.folder, {
      runId: state.draft!.runId,
      expectedVersion: 3,
    });
    expect(again).toMatchObject({
      status: "adopted",
      added: 0,
      filled: 0,
      skipped: 4,
    });
    expect(readFactSheet(project.folder).version).toBe(3);
  } finally {
    project.cleanup();
  }
});

test("依据变化后旧候选不再适用，采用按当前依据拒绝", async () => {
  const project = await prepareWritingProject();
  try {
    seedSheet(project.folder);
    const runner = new FactDraftRunner(
      project.config,
      vi.fn<typeof completeText>().mockResolvedValue(draftingReply()),
    );
    const before = runner.read(project.folder);
    await runner.run(project.folder, {
      runId: randomUUID(),
      reviewKey: before.basisKey!,
      settingsRevision: project.settingsRevision,
    });
    const drafted = runner.read(project.folder);
    expect(drafted.findings).toBe("current");

    const current = readFactSheet(project.folder);
    saveFactSheet(project.folder, {
      expectedVersion: current.version,
      defaultStrategy: "omit",
      groups: current.groups.map(({ id, title }) => ({ id, title })),
      items: current.items.map((item) => ({
        id: item.id,
        groupId: item.groupId,
        label: item.label,
        value: item.value,
        valueStrategy: item.valueStrategy,
        sourceKind: item.sourceKind,
        sourceRef: item.sourceRef,
      })),
    });

    const changed = runner.read(project.folder);
    expect(changed.findings).toBe("stale");
    expect(changed.basisKey).not.toBe(before.basisKey);
    expect(changed.draft).toBeUndefined();
    expect(
      adoptFactDraft(project.folder, {
        runId: drafted.draft!.runId,
        expectedVersion: readFactSheet(project.folder).version,
      }),
    ).toEqual({ status: "input_changed" });
  } finally {
    project.cleanup();
  }
});

test("采用请求无效、记录不存在和版本不符都不改动事实表", async () => {
  const project = await prepareWritingProject();
  try {
    seedSheet(project.folder);
    const runner = new FactDraftRunner(
      project.config,
      vi.fn<typeof completeText>().mockResolvedValue(draftingReply()),
    );
    const before = runner.read(project.folder);
    await runner.run(project.folder, {
      runId: randomUUID(),
      reviewKey: before.basisKey!,
      settingsRevision: project.settingsRevision,
    });
    const { runId } = runner.read(project.folder).draft!;

    expect(() =>
      adoptFactDraft(project.folder, {
        runId: "not-a-run",
        expectedVersion: 1,
      }),
    ).toThrow("事实起草采用请求无效。");
    expect(() =>
      adoptFactDraft(project.folder, { runId, expectedVersion: -1 }),
    ).toThrow("事实起草采用请求无效。");
    expect(
      adoptFactDraft(project.folder, {
        runId: randomUUID(),
        expectedVersion: 1,
      }),
    ).toEqual({ status: "not_found" });
    expect(
      adoptFactDraft(project.folder, { runId, expectedVersion: 99 }),
    ).toMatchObject({ status: "conflict", sheet: { version: 1 } });
    expect(readFactSheet(project.folder).version).toBe(1);
  } finally {
    project.cleanup();
  }
});

test("输出不合法、凭据回显和敏感内容都不产生候选", async () => {
  const project = await prepareWritingProject();
  try {
    const basisKey = new FactDraftRunner(project.config).read(
      project.folder,
    ).basisKey!;

    const invalid = new FactDraftRunner(
      project.config,
      vi
        .fn<typeof completeText>()
        .mockResolvedValue(draftReply([{ title: 1 }])),
    );
    expect(
      await invalid.run(project.folder, {
        runId: randomUUID(),
        reviewKey: basisKey,
        settingsRevision: project.settingsRevision,
      }),
    ).toMatchObject({
      status: "stored",
      run: { status: "failed", failure: { phase: "output", reason: "schema" } },
    });

    const echoed = new FactDraftRunner(
      project.config,
      vi.fn<typeof completeText>().mockResolvedValue(
        draftReply([
          {
            title: "服务承诺",
            items: [candidate({ sourceNote: "development-key" })],
          },
        ]),
      ),
    );
    expect(
      await echoed.run(project.folder, {
        runId: randomUUID(),
        reviewKey: basisKey,
        settingsRevision: project.settingsRevision,
      }),
    ).toMatchObject({
      status: "stored",
      run: {
        status: "failed",
        failure: { phase: "output", reason: "credential_echo" },
      },
    });

    const sensitive = new FactDraftRunner(
      project.config,
      vi.fn<typeof completeText>().mockResolvedValue(
        draftReply([
          {
            title: "服务承诺",
            items: [candidate({ sourceNote: "联系电话：13800138000" })],
          },
        ]),
      ),
    );
    expect(
      await sensitive.run(project.folder, {
        runId: randomUUID(),
        reviewKey: basisKey,
        settingsRevision: project.settingsRevision,
      }),
    ).toMatchObject({
      status: "stored",
      run: {
        status: "failed",
        failure: { phase: "output", reason: "sensitive_output" },
      },
    });
    const rejected = new FactDraftRunner(project.config).read(project.folder);
    expect(rejected.findings).toBe("none");
    expect(rejected.draft).toBeUndefined();

    const runner = new FactDraftRunner(
      project.config,
      vi.fn<typeof completeText>().mockResolvedValue(draftingReply()),
    );
    expect(
      await runner.run(project.folder, {
        runId: randomUUID(),
        reviewKey: basisKey,
        settingsRevision: "0".repeat(64),
      }),
    ).toEqual({ status: "settings_changed" });
    expect(
      await runner.run(project.folder, {
        runId: randomUUID(),
        reviewKey: "0".repeat(64),
        settingsRevision: project.settingsRevision,
      }),
    ).toEqual({ status: "input_changed" });
    expect(
      await runner.run(project.folder, {
        runId: "not-a-run",
        reviewKey: basisKey,
        settingsRevision: project.settingsRevision,
      }),
    ).toEqual({ status: "invalid_request" });
  } finally {
    project.cleanup();
  }
});

test("运行中的请求可取消，重复运行被拒绝，副本里记为中断", async () => {
  const project = await prepareWritingProject();
  try {
    const pending = deferred();
    const runner = new FactDraftRunner(
      project.config,
      vi.fn<typeof completeText>().mockReturnValue(pending.promise),
    );
    const basisKey = runner.read(project.folder).basisKey!;
    const runId = randomUUID();
    const running = runner.run(project.folder, {
      runId,
      reviewKey: basisKey,
      settingsRevision: project.settingsRevision,
    });
    expect(runner.read(project.folder).latest?.status).toBe("running");
    expect(
      await runner.run(project.folder, {
        runId: randomUUID(),
        reviewKey: basisKey,
        settingsRevision: project.settingsRevision,
      }),
    ).toEqual({ status: "already_running" });
    expect(runner.list(project.folder, project.id)).toMatchObject([
      { id: runId, status: "running", projectName: "批量写作测试" },
    ]);

    // 副本没有 worker 接手，仍在运行的请求在副本里直接记为中断。
    const store = new ProjectStore(project.root);
    const copy = store.copy(project.id);
    const copied = new FactDraftRunner(project.config);
    expect(copied.list(store.projectFolder(copy.id), copy.id)).toMatchObject([
      { id: runId, status: "interrupted" },
    ]);

    expect(runner.cancel(project.folder, runId)).toBe(true);
    pending.resolve(draftingReply());
    expect(await running).toMatchObject({
      status: "stored",
      run: { status: "cancelled" },
    });
    expect(runner.cancel(project.folder, runId)).toBe(false);
    expect(runner.read(project.folder).findings).toBe("none");
  } finally {
    project.cleanup();
  }
});

test("已完成的起草可从任务列表清理，记录仍保留", async () => {
  const project = await prepareWritingProject();
  try {
    const runner = new FactDraftRunner(
      project.config,
      vi.fn<typeof completeText>().mockResolvedValue(draftingReply()),
    );
    const basisKey = runner.read(project.folder).basisKey!;
    await runner.run(project.folder, {
      runId: randomUUID(),
      reviewKey: basisKey,
      settingsRevision: project.settingsRevision,
    });
    expect(
      runner.list(project.folder, project.id)[0].dismissedAt,
    ).toBeUndefined();

    expect(dismissFinishedTasks(project.folder)).toBe(1);
    const [task] = runner.list(project.folder, project.id);
    expect(task.dismissedAt).toBeTruthy();
    expect(runner.read(project.folder).findings).toBe("current");
  } finally {
    project.cleanup();
  }
});

test("缺值方式为留占位时，不写入模型擅自给出的示例值", async () => {
  const project = await prepareWritingProject();
  try {
    const { folder, settingsRevision, config } = project;
    const runner = new FactDraftRunner(config, async () =>
      draftReply([
        {
          title: "服务承诺",
          items: [
            candidate({
              sourceKind: "ai",
              value: "30 分钟到场",
              sourceNote: "示例",
            }),
          ],
        },
      ]),
    );
    const runId = randomUUID();
    await runner.run(folder, {
      runId,
      reviewKey: runner.read(folder).basisKey!,
      settingsRevision,
    });
    expect(adoptFactDraft(folder, { runId, expectedVersion: 0 }).status).toBe(
      "adopted",
    );
    expect(readFactSheet(folder).items[0].value).toBe(FACT_PLACEHOLDER);
  } finally {
    project.cleanup();
  }
});

function readBasis(folder: string) {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readFactDraftBasis(db);
  } finally {
    db.close();
  }
}

function seedAnalysis(folder: string, confirm: boolean) {
  const db = new DatabaseSync(join(folder, "project.db"));
  const now = new Date().toISOString();
  const versions = {} as AnalysisConfirmation["versions"];
  db.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
  db.prepare(
    "INSERT INTO scope_version(version,token,payload_json,confirmed_at) VALUES(1,?,?,?)",
  ).run("test-token", "{}", now);
  db.exec("UPDATE step_state SET status='completed' WHERE step_key='import'");
  for (const key of technicalAnalysisKeys) {
    versions[key] = 1;
    const payload =
      key === "projectInfo"
        ? [{ label: "项目名称", value: "独立商务项目" }]
        : { manual: { state: "not_applicable", reason: "测试无需此项" } };
    db.prepare(
      "INSERT INTO analysis_result(item_key,version,scope_version,payload_json,error,created_at) VALUES(?,1,1,?,NULL,?)",
    ).run(key, JSON.stringify(payload), now);
  }
  db.exec("COMMIT");
  db.close();
  if (confirm) confirmAnalysis(folder, { scopeVersion: 1, versions });
}

test("独立商务标无目录时按当前已确认解析起草，不虚构目录，人员候选可提取", async () => {
  const project = await prepareWritingProject();
  try {
    const before = readBasis(project.folder);
    if (before.status !== "ready") throw new Error("样本依据应已就绪");
    expect(JSON.parse(before.materialJson).outline.length).toBeGreaterThan(0);

    new ProjectStore(project.root).switchMode(project.id, "business");
    const basis = readBasis(project.folder);
    if (basis.status !== "ready")
      throw new Error("独立商务标取消目录后应可起草");
    expect(JSON.parse(basis.materialJson).outline).toEqual([]);
    expect(basis.analysis.map(({ key, version }) => [key, version])).toEqual(
      before.analysis.map(({ key, version }) => [key, version]),
    );

    const runner = new FactDraftRunner(
      project.config,
      vi.fn<typeof completeText>().mockResolvedValue(draftingReply()),
    );
    expect(runner.read(project.folder)).toMatchObject({
      basis: "ready",
      findings: "none",
    });
    await runner.run(project.folder, {
      runId: randomUUID(),
      reviewKey: basis.basisKey,
      settingsRevision: project.settingsRevision,
    });
    const drafted = runner.read(project.folder);
    expect(drafted.findings).toBe("current");
    expect(
      drafted.draft?.groups
        .flatMap(({ items }) => items)
        .some((item) => item.category === "person"),
    ).toBe(true);
  } finally {
    project.cleanup();
  }
});

function currentVersions(folder: string) {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    const versions = {} as AnalysisConfirmation["versions"];
    for (const key of technicalAnalysisKeys) {
      const row = db
        .prepare(
          "SELECT max(version) AS version FROM analysis_result WHERE item_key=?",
        )
        .get(key);
      versions[key] = Number(row?.version);
    }
    return versions;
  } finally {
    db.close();
  }
}

test("独立商务标用新确认的解析版本，未确认则过期；其他模式仍要目录", async () => {
  const project = await prepareWritingProject();
  try {
    const info = readAnalysis<{ label: string; value: string }[]>(
      project.folder,
      "projectInfo",
    );
    const fields = info.result?.payload ?? [];
    editProjectInfo(project.folder, {
      scopeVersion: info.lockedVersion!,
      resultVersion: info.result!.version,
      values: fields.map((field, index) =>
        index === 0 ? `${field.value}（修订）` : field.value,
      ),
    });
    expect(readBasis(project.folder).status).toBe("stale");

    new ProjectStore(project.root).switchMode(project.id, "business");
    expect(readBasis(project.folder).status).toBe("stale");

    const bumped = readAnalysis(project.folder, "projectInfo");
    confirmAnalysis(project.folder, {
      scopeVersion: info.lockedVersion!,
      versions: currentVersions(project.folder),
    });
    const ready = readBasis(project.folder);
    if (ready.status !== "ready") throw new Error("重新确认解析后应可起草");
    expect(
      ready.analysis.find(({ key }) => key === "projectInfo")?.version,
    ).toBe(bumped.result!.version);
    expect(JSON.parse(ready.materialJson).outline).toEqual([]);

    const root = mkdtempSync(join(tmpdir(), "fact-draft-mode-"));
    try {
      const store = new ProjectStore(root);
      const technical = store.create("无目录技术标");
      seedAnalysis(store.projectFolder(technical.id), true);
      expect(readBasis(store.projectFolder(technical.id)).status).toBe(
        "outline_required",
      );

      const unconfirmed = store.create("未确认商务标", undefined, "business");
      seedAnalysis(store.projectFolder(unconfirmed.id), false);
      expect(readBasis(store.projectFolder(unconfirmed.id)).status).toBe(
        "stale",
      );

      const business = store.create("无目录商务标", undefined, "business");
      seedAnalysis(store.projectFolder(business.id), true);
      const seeded = readBasis(store.projectFolder(business.id));
      if (seeded.status !== "ready")
        throw new Error("新建商务标确认解析后应可起草");
      expect(JSON.parse(seeded.materialJson).outline).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  } finally {
    project.cleanup();
  }
});

test("自动整理分流人员、报价和期限，无原文的招标取值保留为缺项", async () => {
  const project = await prepareWritingProject();
  try {
    const { folder, config, settingsRevision } = project;
    const runner = new FactDraftRunner(config, async () =>
      draftReply([
        {
          title: "项目要求",
          items: [
            candidate({ label: "服务期限" }),
            candidate({ category: "price", label: "总价", value: null }),
            candidate({ category: "person", label: "项目经理", value: null }),
            candidate({ label: "到场时间", value: "不存在的招标原文12345" }),
          ],
        },
      ]),
    );
    const runId = randomUUID();
    await runner.run(folder, {
      runId,
      reviewKey: runner.read(folder).basisKey!,
      settingsRevision,
    });
    expect(
      adoptFactDraft(folder, { runId, expectedVersion: 0, organize: true }),
    ).toMatchObject({
      status: "adopted",
      added: 1,
      sheet: {
        items: [
          { label: "到场时间", value: FACT_PLACEHOLDER, status: "draft" },
        ],
      },
    });
  } finally {
    project.cleanup();
  }
});
