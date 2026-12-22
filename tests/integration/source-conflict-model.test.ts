import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test, vi } from "vitest";
import type { SourceBlock } from "@chengtou/contracts";
import {
  decideAddendumConflict,
  listAddendumConflicts,
} from "../../apps/desktop/src/main/modules/analysis/addendum-conflicts";
import {
  confirmScope,
  projectScopes,
} from "../../apps/desktop/src/main/modules/project/bid-scopes";
import type { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
import { TextModelSettingsStore } from "../../apps/desktop/src/main/infra/config/text-model-settings";
import { ConflictModelRunner } from "../../apps/desktop/src/main/modules/ingest/conflict-model-runner";
import { dismissFinishedTasks } from "../../apps/desktop/src/main/modules/writing/dismiss-finished-tasks";
import {
  importSource,
  setSourceRole,
} from "../../apps/desktop/src/main/modules/ingest/project-sources";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { convertSource } from "../../apps/desktop/src/main/modules/ingest/source-conversion";
import {
  confirmRange,
  previewRange,
} from "../../apps/desktop/src/main/modules/project/working-range";
import { deferred, type Completion } from "./support/writing-project";

/**
 * 样本项目：招标原文两份条款已由本地规则定位，补遗另有三条待模型补充的块
 * （规则没定位到原文的补充条款、无条款号无关键词的段落），以及一条含联系方式的块。
 */
async function prepareImportProject() {
  const root = mkdtempSync(join(tmpdir(), "conflict-model-"));
  const store = new ProjectStore(root);
  const { id } = store.create("补遗识别");
  const folder = store.projectFolder(id);
  const tender = await importSource(
    folder,
    resolve("resources/fixtures/tender.docx"),
  );
  await convertSource(folder, tender.sourceId);
  const addendum = await importSource(
    folder,
    resolve("resources/fixtures/lots.docx"),
  );
  await convertSource(folder, addendum.sourceId);
  setSourceRole(folder, addendum.sourceId, "addendum");

  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    const add = (sourceId: string, block: SourceBlock) =>
      db
        .prepare("INSERT INTO source_block VALUES (?,1,?,?)")
        .run(sourceId, block.ordinal, JSON.stringify(block));
    add(tender.sourceId, {
      ordinal: 10,
      kind: "paragraph",
      text: "4.2.4 车辆配置：抢修车辆不少于 2 辆。",
    });
    add(tender.sourceId, {
      ordinal: 11,
      kind: "paragraph",
      text: "第四条 投标保证金：人民币 5 万元。",
    });
    add(addendum.sourceId, {
      ordinal: 10,
      kind: "paragraph",
      text: "4.2.4 车辆配置：删除「抢修车辆不少于 2 辆」，其余不变。",
    });
    add(addendum.sourceId, {
      ordinal: 11,
      kind: "paragraph",
      text: "第四条 投标保证金调整为人民币 3 万元。",
    });
    add(addendum.sourceId, {
      ordinal: 12,
      kind: "paragraph",
      text: "新增：投标人须提供近三年同类业绩证明。",
    });
    add(addendum.sourceId, {
      ordinal: 13,
      kind: "paragraph",
      text: "本补遗自发布之日起生效。",
    });
    add(addendum.sourceId, {
      ordinal: 14,
      kind: "heading",
      level: 1,
      text: "一、修改内容",
    });
    add(addendum.sourceId, {
      ordinal: 15,
      kind: "paragraph",
      text: "联系人电话：010-12345678",
    });
  } finally {
    db.close();
  }

  const config = new TextModelSettingsStore(join(root, "test-config"));
  const empty = config.read();
  if (empty.status !== "empty") throw new Error("配置应从空值开始");
  const saved = config.save({
    expectedRevision: empty.revision,
    model: {
      baseUrl: "https://model.invalid/v1",
      model: "test-model",
      jsonMode: true,
      timeoutMs: 1000,
    },
    apiKey: "development-key",
  });
  if (saved.status !== "saved") throw new Error("测试配置保存失败");

  const key = (ordinal: number) => `${addendum.sourceId}:1:${ordinal}`;
  return {
    root,
    store,
    id,
    folder,
    tenderId: tender.sourceId,
    addendumId: addendum.sourceId,
    key,
    config,
    settingsRevision: saved.settings.revision,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

function modelReply(items: unknown[]): Completion {
  return {
    ok: true,
    content: JSON.stringify({ items }),
    elapsedMs: 12,
    usage: { inputTokens: 10, outputTokens: 20 },
  };
}

/** 拟发送材料里补遗块与原文块对应的别名。 */
function aliases(project: Awaited<ReturnType<typeof prepareImportProject>>) {
  const runner = new ConflictModelRunner(project.config);
  const review = runner.material(project.folder);
  if (review.status !== "ready") throw new Error("样本材料应齐备");
  return {
    review,
    addendum: (ordinal: number) =>
      review.sources.addenda.find(({ source }) => source.ordinal === ordinal)!
        .id,
    original: (ordinal: number) =>
      review.sources.originals.find(
        ({ source }) =>
          source.fileId === project.tenderId && source.ordinal === ordinal,
      )!.id,
  };
}

test("模型补充识别的条款并入对照，本地规则的结果不受影响", async () => {
  const project = await prepareImportProject();
  try {
    const runner = new ConflictModelRunner(project.config);
    const before = runner.read(project.folder);
    expect(before).toMatchObject({ basis: "ready", findings: "none" });
    expect(before.latest).toBeNull();
    expect(before.identified).toEqual([]);
    expect(before.basisKey).toMatch(/^[a-f0-9]{64}$/);

    const { review, addendum, original } = aliases(project);
    expect(review.reviewKey).toBe(before.basisKey);
    // 规则已定位到原文的两条和补遗自身的标题不送模型；含联系方式的块也不送。
    const sent = review.sources.addenda.map(({ source }) => source.ordinal);
    expect(sent).toContain(12);
    expect(sent).toContain(13);
    expect(sent).not.toContain(10);
    expect(sent).not.toContain(11);
    expect(sent).not.toContain(14);
    expect(sent).not.toContain(15);
    expect(before.reviewBlocks).toBe(sent.length);
    expect(before.excludedSensitive).toBeGreaterThanOrEqual(1);

    const send = vi.fn<typeof completeText>().mockResolvedValue(
      modelReply([
        { addendumId: addendum(12), kind: "add", originalId: original(11) },
        { addendumId: addendum(13), kind: "modify", originalId: null },
        // 同一块重复报告只取第一条。
        { addendumId: addendum(13), kind: "repeal", originalId: null },
      ]),
    );
    const running = new ConflictModelRunner(project.config, send);
    const result = await running.run(project.folder, {
      runId: randomUUID(),
      reviewKey: before.basisKey!,
      settingsRevision: project.settingsRevision,
    });
    expect(result).toMatchObject({
      status: "stored",
      run: { status: "completed", model: "test-model" },
    });

    // 材料只含别名和文本，不含凭据，也不含真实文件编号与块号标签。
    const material = send.mock.calls[0][1][1].content;
    expect(material).toContain("本补遗自发布之日起生效。");
    expect(material).not.toContain("development-key");
    expect(material).not.toContain(project.tenderId);
    expect(material).not.toContain("010-12345678");

    const state = runner.read(project.folder);
    expect(state.findings).toBe("current");
    expect(state.identified).toEqual([
      {
        key: project.key(12),
        kind: "add",
        original: {
          fileId: project.tenderId,
          generation: 1,
          ordinal: 11,
          label: expect.stringContaining("块 11"),
        },
      },
      { key: project.key(13), kind: "modify" },
    ]);

    const conflicts = new Map(
      listAddendumConflicts(project.folder).map((conflict) => [
        conflict.key,
        conflict,
      ]),
    );
    // 规则已定位的条款保持规则判定。
    expect(conflicts.get(project.key(10))).toMatchObject({
      kind: "repeal",
      origin: "rule",
      clause: "4.2.4",
      decision: "pending",
    });
    expect(conflicts.get(project.key(11))).toMatchObject({
      kind: "modify",
      origin: "rule",
      clause: "四",
      decision: "pending",
    });
    // 规则识别了改动类型但没定位到原文的条款，由模型补出处。
    expect(conflicts.get(project.key(12))).toMatchObject({
      kind: "add",
      origin: "model",
      decision: "pending",
      original: { fileId: project.tenderId, ordinal: 11 },
    });
    // 规则没识别的块，由模型给出改动类型。
    expect(conflicts.get(project.key(13))).toMatchObject({
      kind: "modify",
      origin: "model",
      decision: "pending",
    });
    expect(conflicts.get(project.key(13))?.original).toBeUndefined();
    expect(conflicts.has(project.key(15))).toBe(false);

    // 模型识别出的条款与规则条款一样逐条确认。
    decideAddendumConflict(project.folder, project.key(13), "adopt_revised");
    expect(
      listAddendumConflicts(project.folder).find(
        (conflict) => conflict.key === project.key(13),
      )?.decision,
    ).toBe("adopt_revised");
  } finally {
    project.cleanup();
  }
});

test("源文件角色变化后旧结果不再参与对照", async () => {
  const project = await prepareImportProject();
  try {
    const { addendum } = aliases(project);
    const runner = new ConflictModelRunner(
      project.config,
      vi
        .fn<typeof completeText>()
        .mockResolvedValue(
          modelReply([
            { addendumId: addendum(13), kind: "modify", originalId: null },
          ]),
        ),
    );
    const before = runner.read(project.folder);
    await runner.run(project.folder, {
      runId: randomUUID(),
      reviewKey: before.basisKey!,
      settingsRevision: project.settingsRevision,
    });
    expect(runner.read(project.folder).findings).toBe("current");

    // 角色变化后依据跟着变，旧结果不再适用。
    setSourceRole(project.folder, project.addendumId, "clarification");
    const changed = runner.read(project.folder);
    expect(changed.basis).toBe("ready");
    expect(changed.findings).toBe("stale");
    expect(changed.basisKey).not.toBe(before.basisKey);
    expect(changed.identified).toEqual([]);
    expect(
      listAddendumConflicts(project.folder).map((conflict) => conflict.key),
    ).not.toContain(project.key(13));

    // 角色改回补遗后依据与发送时一致，结果重新适用；决议仍须重新逐条确认。
    setSourceRole(project.folder, project.addendumId, "addendum");
    expect(runner.read(project.folder)).toMatchObject({
      basis: "ready",
      findings: "current",
      basisKey: before.basisKey,
    });
    expect(
      listAddendumConflicts(project.folder).find(
        (conflict) => conflict.key === project.key(13),
      ),
    ).toMatchObject({ origin: "model", decision: "pending" });
  } finally {
    project.cleanup();
  }
});

test("输出不合法和凭据回显都不产生条款", async () => {
  const project = await prepareImportProject();
  try {
    const { addendum, original } = aliases(project);
    const basisKey = new ConflictModelRunner(project.config).read(
      project.folder,
    ).basisKey!;
    const cases = [
      {
        content: JSON.stringify({
          items: [{ addendumId: "addendum-9", kind: "add", originalId: null }],
        }),
        reason: "addendum",
      },
      {
        content: JSON.stringify({
          items: [
            { addendumId: addendum(13), kind: "add", originalId: "original-9" },
          ],
        }),
        reason: "original",
      },
      {
        content: JSON.stringify({
          items: [
            { addendumId: addendum(13), kind: "replace", originalId: null },
          ],
        }),
        reason: "schema",
      },
      {
        content: JSON.stringify({
          items: Array.from({ length: 201 }, () => ({
            addendumId: addendum(13),
            kind: "add",
            originalId: null,
          })),
        }),
        reason: "limit",
      },
      {
        content: JSON.stringify({
          items: [
            {
              addendumId: addendum(13),
              kind: "add",
              originalId: original(11),
            },
          ],
        }).replace('"add"', '"development-key"'),
        reason: "credential_echo",
      },
    ];
    for (const { content, reason } of cases) {
      const runner = new ConflictModelRunner(
        project.config,
        vi.fn<typeof completeText>().mockResolvedValue({
          ok: true,
          content,
          elapsedMs: 12,
          usage: { inputTokens: 10, outputTokens: 20 },
        }),
      );
      expect(
        await runner.run(project.folder, {
          runId: randomUUID(),
          reviewKey: basisKey,
          settingsRevision: project.settingsRevision,
        }),
      ).toMatchObject({
        status: "stored",
        run: { status: "failed", failure: { phase: "output", reason } },
      });
    }
    const rejected = new ConflictModelRunner(project.config).read(
      project.folder,
    );
    expect(rejected.findings).toBe("none");
    expect(rejected.identified).toEqual([]);
    expect(
      listAddendumConflicts(project.folder).map((conflict) => conflict.origin),
    ).not.toContain("model");
  } finally {
    project.cleanup();
  }
});

test("请求无效、依据不符和设置变更时都不发送", async () => {
  const project = await prepareImportProject();
  try {
    const send = vi.fn<typeof completeText>();
    const runner = new ConflictModelRunner(project.config, send);
    const basisKey = runner.read(project.folder).basisKey!;

    expect(
      await runner.run(project.folder, {
        runId: "not-a-run",
        reviewKey: basisKey,
        settingsRevision: project.settingsRevision,
      }),
    ).toEqual({ status: "invalid_request" });
    expect(
      await runner.run(project.folder, {
        runId: randomUUID(),
        reviewKey: "0".repeat(64),
        settingsRevision: project.settingsRevision,
      }),
    ).toEqual({ status: "input_changed" });
    expect(
      await runner.run(project.folder, {
        runId: randomUUID(),
        reviewKey: basisKey,
        settingsRevision: "0".repeat(64),
      }),
    ).toEqual({ status: "settings_changed" });
    expect(send).not.toHaveBeenCalled();
  } finally {
    project.cleanup();
  }
});

test("没有原文、没有补遗或规则已覆盖全部条款时不发送", async () => {
  const root = mkdtempSync(join(tmpdir(), "conflict-model-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("缺少依据");
    const folder = store.projectFolder(id);
    const config = new TextModelSettingsStore(join(root, "test-config"));
    const send = vi.fn<typeof completeText>();
    const runner = new ConflictModelRunner(config, send);
    const request = {
      runId: randomUUID(),
      reviewKey: "0".repeat(64),
      settingsRevision: "0".repeat(64),
    };

    expect(runner.read(folder)).toMatchObject({
      basis: "sources_required",
      basisKey: null,
      findings: "none",
      reviewBlocks: 0,
      excludedSensitive: 0,
    });
    expect(await runner.run(folder, request)).toEqual({
      status: "sources_required",
    });
    expect(runner.material(folder)).toEqual({
      status: "blocked",
      reason: "sources_required",
    });

    const project = await prepareImportProject();
    try {
      const tenderOnly = new DatabaseSync(join(project.folder, "project.db"));
      try {
        // 只留规则已定位到原文的条款和补遗自身的标题，没有需要模型补充的块。
        // 标段候选引用了被删的块，这里只为构造依据，读取不受影响。
        tenderOnly.exec("PRAGMA foreign_keys=OFF");
        tenderOnly
          .prepare(
            "DELETE FROM source_block WHERE source_file_id=? AND ordinal NOT IN (10,11,14)",
          )
          .run(project.addendumId);
      } finally {
        tenderOnly.close();
      }
      const resolved = new ConflictModelRunner(project.config, send);
      expect(resolved.read(project.folder).basis).toBe("nothing_to_review");
      expect(await resolved.run(project.folder, request)).toEqual({
        status: "nothing_to_review",
      });
      expect(resolved.material(project.folder)).toEqual({
        status: "blocked",
        reason: "nothing_to_review",
      });
    } finally {
      project.cleanup();
    }
    expect(send).not.toHaveBeenCalled();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("运行中的请求可取消，重复运行被拒绝，副本里记为中断", async () => {
  const project = await prepareImportProject();
  try {
    const { addendum } = aliases(project);
    const pending = deferred();
    const runner = new ConflictModelRunner(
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
      { id: runId, status: "running", projectName: "补遗识别" },
    ]);

    // 副本没有 worker 接手，仍在运行的请求在副本里直接记为中断。
    const copy = project.store.copy(project.id);
    expect(
      runner.list(project.store.projectFolder(copy.id), copy.id),
    ).toMatchObject([{ id: runId, status: "interrupted" }]);

    expect(runner.cancel(project.folder, runId)).toBe(true);
    pending.resolve(
      modelReply([
        { addendumId: addendum(13), kind: "modify", originalId: null },
      ]),
    );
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

test("已完成的识别可从任务列表清理，记录仍保留", async () => {
  const project = await prepareImportProject();
  try {
    const { addendum } = aliases(project);
    const runner = new ConflictModelRunner(
      project.config,
      vi
        .fn<typeof completeText>()
        .mockResolvedValue(
          modelReply([
            { addendumId: addendum(13), kind: "modify", originalId: null },
          ]),
        ),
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
    expect(runner.list(project.folder, project.id)[0].dismissedAt).toBeTruthy();
    expect(runner.read(project.folder).findings).toBe("current");
  } finally {
    project.cleanup();
  }
});

test("已锁定工作范围后识别出新条款，导入步骤转为待复核", async () => {
  const project = await prepareImportProject();
  try {
    const options = projectScopes(project.folder);
    confirmScope(project.folder, options.revision, options.candidates[1].id);
    for (const ordinal of [10, 11, 12])
      decideAddendumConflict(
        project.folder,
        project.key(ordinal),
        "adopt_revised",
      );
    expect(previewRange(project.folder).pendingAddenda).toBe(0);
    expect(
      confirmRange(project.folder, previewRange(project.folder).token),
    ).toBe(1);
    expect(project.store.open(project.id)?.steps.import).toBe("completed");

    const { addendum } = aliases(project);
    const runner = new ConflictModelRunner(
      project.config,
      vi
        .fn<typeof completeText>()
        .mockResolvedValue(
          modelReply([
            { addendumId: addendum(13), kind: "modify", originalId: null },
          ]),
        ),
    );
    await runner.run(project.folder, {
      runId: randomUUID(),
      reviewKey: runner.read(project.folder).basisKey!,
      settingsRevision: project.settingsRevision,
    });
    expect(project.store.open(project.id)?.steps.import).toBe("stale");
    expect(previewRange(project.folder).pendingAddenda).toBe(1);
  } finally {
    project.cleanup();
  }
});

test("尚未升级的项目库不返回识别任务", async () => {
  const project = await prepareImportProject();
  try {
    const runner = new ConflictModelRunner(project.config);
    const db = new DatabaseSync(join(project.folder, "project.db"));
    try {
      db.exec("PRAGMA user_version=30");
    } finally {
      db.close();
    }
    expect(runner.list(project.folder, project.id)).toEqual([]);
  } finally {
    project.cleanup();
  }
});
