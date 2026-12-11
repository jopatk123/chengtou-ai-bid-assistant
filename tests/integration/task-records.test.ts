import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test, vi } from "vitest";
import type { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
import { dismissFinishedTasks } from "../../apps/desktop/src/main/modules/writing/dismiss-finished-tasks";
import { PROJECT_SCHEMA_VERSION } from "../../apps/desktop/src/main/project-schema";
import { SectionBatchRunner } from "../../apps/desktop/src/main/modules/writing/section-batch-runner";
import { SectionModelRunner } from "../../apps/desktop/src/main/modules/writing/section-model-runner";
import { prepareWritingProject, reply, until } from "./support/writing-project";

test("清理只隐藏全部成功的记录，失败记录和章节追溯保留", async () => {
  const project = await prepareWritingProject();
  try {
    const send = vi
      .fn<typeof completeText>()
      .mockResolvedValueOnce(reply("正文一"))
      .mockResolvedValueOnce(reply("正文二"))
      .mockResolvedValueOnce({ ok: false, elapsedMs: 9, reason: "network" })
      .mockResolvedValue(reply("正文三"));
    const models = new SectionModelRunner(project.config, send);
    const batch = new SectionBatchRunner(models, project.config);
    const items = () =>
      batch.preview(project.folder).map(({ chapterId, reviewKey }) => ({
        chapterId,
        reviewKey: reviewKey!,
      }));

    const succeededId = randomUUID();
    expect(
      batch.start(project.folder, {
        batchId: succeededId,
        settingsRevision: project.settingsRevision,
        concurrency: 1,
        items: items(),
      }),
    ).toEqual({ status: "started" });
    const succeeded = await until(
      () => batch.read(project.folder, succeededId),
      (state) => state.status === "completed",
    );
    expect(succeeded.items.map(({ status }) => status)).toEqual([
      "completed",
      "completed",
    ]);

    const mixedId = randomUUID();
    expect(
      batch.start(project.folder, {
        batchId: mixedId,
        settingsRevision: project.settingsRevision,
        concurrency: 1,
        items: items(),
      }),
    ).toEqual({ status: "started" });
    const mixed = await until(
      () => batch.read(project.folder, mixedId),
      (state) => state.status === "completed",
    );
    expect(mixed.items.map(({ status }) => status)).toEqual([
      "failed",
      "completed",
    ]);

    const before = models.list(project.folder, project.id);
    expect(before).toHaveLength(4);
    expect(before.every(({ dismissedAt }) => dismissedAt === undefined)).toBe(
      true,
    );
    expect(
      batch
        .list(project.folder, project.id)
        .every(({ dismissedAt }) => dismissedAt === undefined),
    ).toBe(true);

    // 三条成功请求加一个全部成功的批次；失败请求和含失败小节的批次保留。
    expect(dismissFinishedTasks(project.folder)).toBe(4);

    const runs = models.list(project.folder, project.id);
    expect(
      runs
        .filter(({ dismissedAt }) => dismissedAt !== undefined)
        .map(({ status }) => status),
    ).toEqual(["completed", "completed", "completed"]);
    expect(
      runs
        .filter(({ dismissedAt }) => dismissedAt === undefined)
        .map(({ status }) => status),
    ).toEqual(["failed"]);
    expect(
      batch
        .list(project.folder, project.id)
        .map(({ id, dismissedAt }) => [id, dismissedAt !== undefined]),
    ).toEqual([
      [mixedId, false],
      [succeededId, true],
    ]);

    // 记录本身保留：章节仍能读到候选和调用，批量明细仍可按编号读取。
    const [a] = project.chapters;
    const stored = models.read(project.folder, a);
    expect(stored.latest).toMatchObject({ status: "failed" });
    expect(stored.candidate?.markdown).toContain("正文一");
    expect(batch.read(project.folder, succeededId)?.items).toHaveLength(2);

    expect(dismissFinishedTasks(project.folder)).toBe(0);
  } finally {
    project.cleanup();
  }
});

test("没有清理标记列的旧项目库照常列出任务，清理时随写入升级", async () => {
  const project = await prepareWritingProject();
  try {
    const send = vi.fn<typeof completeText>().mockResolvedValue(reply("正文"));
    const models = new SectionModelRunner(project.config, send);
    const batch = new SectionBatchRunner(models, project.config);
    const batchId = randomUUID();
    expect(
      batch.start(project.folder, {
        batchId,
        settingsRevision: project.settingsRevision,
        concurrency: 1,
        items: batch
          .preview(project.folder)
          .map(({ chapterId, reviewKey }) => ({
            chapterId,
            reviewKey: reviewKey!,
          })),
      }),
    ).toEqual({ status: "started" });
    await until(
      () => batch.read(project.folder, batchId),
      (state) => state.status === "completed",
    );

    const file = join(project.folder, "project.db");
    const old = new DatabaseSync(file);
    try {
      old.exec(
        "ALTER TABLE section_model_run DROP COLUMN dismissed_at; ALTER TABLE section_batch DROP COLUMN dismissed_at; PRAGMA user_version=26;",
      );
    } finally {
      old.close();
    }

    expect(models.list(project.folder, project.id)).toHaveLength(2);
    expect(batch.list(project.folder, project.id)).toHaveLength(1);

    expect(dismissFinishedTasks(project.folder)).toBe(3);

    const upgraded = new DatabaseSync(file, { readOnly: true });
    try {
      expect(upgraded.prepare("PRAGMA user_version").get()?.user_version).toBe(
        PROJECT_SCHEMA_VERSION,
      );
    } finally {
      upgraded.close();
    }
    expect(
      models
        .list(project.folder, project.id)
        .every(({ dismissedAt }) => dismissedAt !== undefined),
    ).toBe(true);
  } finally {
    project.cleanup();
  }
});
