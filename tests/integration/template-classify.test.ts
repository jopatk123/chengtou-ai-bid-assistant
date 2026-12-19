import { DatabaseSync } from "node:sqlite";
import { migrateProject } from "../../apps/desktop/src/main/project-schema";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import type { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
import { TextModelSettingsStore } from "../../apps/desktop/src/main/infra/config/text-model-settings";
import { TemplateClassifyRunner } from "../../apps/desktop/src/main/modules/template/template-classify-runner";
import {
  confirmTemplate,
  updateTemplateField,
} from "../../apps/desktop/src/main/modules/template/template-field-edit";
import { rescanTemplateFields } from "../../apps/desktop/src/main/modules/template/template-field-store";
import { importTemplateDraft } from "../../apps/desktop/src/main/modules/template/template-import";
import { readTemplateSummary } from "../../apps/desktop/src/main/modules/template/template-read";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { deferred, type Completion } from "./support/writing-project";
import { writeTemplateDraft } from "./support/template-draft";

type Project = Awaited<ReturnType<typeof makeProject>>;

async function makeProject() {
  const root = mkdtempSync(join(tmpdir(), "bid-template-classify-"));
  const store = new ProjectStore(root);
  const { id } = store.create("完整投标", undefined, "full");
  const folder = join(root, id);
  const draft = join(root, "商务底稿.docx");
  await writeTemplateDraft(draft);
  await importTemplateDraft(folder, draft);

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
  return {
    root,
    folder,
    config,
    settingsRevision: saved.settings.revision,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

function ok(fields: unknown[]): Completion {
  return {
    ok: true,
    content: JSON.stringify({ fields }),
    elapsedMs: 12,
    usage: { inputTokens: 10, outputTokens: 20 },
  };
}

function suggestion(project: Project, overrides: Record<string, unknown> = {}) {
  const [field] = readTemplateSummary(project.folder)!.fields;
  return {
    id: field.id,
    fillBy: "rule",
    kind: "text",
    required: true,
    signature: false,
    instruction: "填招标公告上的项目名称",
    ...overrides,
  };
}

function runner(
  project: Project,
  send: ReturnType<typeof vi.fn<typeof completeText>>,
) {
  return new TemplateClassifyRunner(project.config, send);
}

function classifyRequest(project: Project, reviewKey: string) {
  return {
    runId: randomUUID(),
    reviewKey,
    settingsRevision: project.settingsRevision,
  };
}

test("AI 分类建议通过校验后写回字段，状态由未分类变为仍然适用", async () => {
  const project = await makeProject();
  try {
    const send = vi
      .fn<typeof completeText>()
      .mockResolvedValue(ok([suggestion(project)]));
    const classify = runner(project, send);
    const before = classify.read(project.folder);
    expect(before.suggestions).toBe("none");
    expect(before.reviewKey).toMatch(/^[a-f0-9]{64}$/);

    const material = classify.material(project.folder);
    expect(material.status).toBe("ready");
    if (material.status !== "ready") throw new Error("材料应就绪");
    expect(material.data.fields).toHaveLength(1);
    expect(material.data.fields[0]).not.toHaveProperty("value");

    const result = await classify.run(
      project.folder,
      classifyRequest(project, before.reviewKey!),
    );
    expect(result).toMatchObject({
      status: "stored",
      run: { status: "completed", applied: 1, model: "test-model" },
    });
    expect(send.mock.calls[0][1][1].content).toContain("项目名称");

    const [field] = readTemplateSummary(project.folder)!.fields;
    expect(field).toMatchObject({
      fillBy: "rule",
      kind: "text",
      required: true,
      signature: false,
      instruction: "填招标公告上的项目名称",
      version: 2,
      status: "pending",
    });
    const after = classify.read(project.folder);
    expect(after.suggestions).toBe("current");
    expect(after.reviewKey).toBe(before.reviewKey);
    expect(after.model).toBe("test-model");
    expect(after.latest?.status).toBe("completed");
    // 写回只改「怎么填」，不改依据，所以建议不会因为分类本身变成过期。
    expect(after.reviewedAt).toBeTruthy();
  } finally {
    project.cleanup();
  }
});

test("回复里有材料外的字段时整批作废，运行记为失败且不改字段", async () => {
  const project = await makeProject();
  try {
    const send = vi
      .fn<typeof completeText>()
      .mockResolvedValue(
        ok([suggestion(project), suggestion(project, { id: "编造的字段" })]),
      );
    const classify = runner(project, send);
    const state = classify.read(project.folder);
    const result = await classify.run(
      project.folder,
      classifyRequest(project, state.reviewKey!),
    );
    expect(result).toMatchObject({
      status: "stored",
      run: {
        status: "failed",
        failure: { phase: "output", reason: "unknown_field" },
      },
    });
    expect(readTemplateSummary(project.folder)!.fields[0].version).toBe(1);
    expect(classify.read(project.folder).suggestions).toBe("none");
  } finally {
    project.cleanup();
  }
});

test("签章位即使被模型标成 AI 也按人工写回", async () => {
  const project = await makeProject();
  try {
    const send = vi
      .fn<typeof completeText>()
      .mockResolvedValue(
        ok([suggestion(project, { signature: true, fillBy: "ai" })]),
      );
    const classify = runner(project, send);
    const state = classify.read(project.folder);
    await classify.run(
      project.folder,
      classifyRequest(project, state.reviewKey!),
    );
    const [field] = readTemplateSummary(project.folder)!.fields;
    expect(field.signature).toBe(true);
    expect(field.fillBy).toBe("manual");
  } finally {
    project.cleanup();
  }
});

test("重扫保留人工定义；改名后依据变化，旧请求被拒且建议标记为过期", async () => {
  const project = await makeProject();
  try {
    const send = vi
      .fn<typeof completeText>()
      .mockResolvedValue(ok([suggestion(project)]));
    const classify = runner(project, send);
    const first = classify.read(project.folder);
    await classify.run(
      project.folder,
      classifyRequest(project, first.reviewKey!),
    );
    expect(classify.read(project.folder).suggestions).toBe("current");

    // 重扫按位置对位，不把分类写回的填法与说明抹掉。
    const rescanned = await rescanTemplateFields(project.folder);
    expect(rescanned.fields[0]).toMatchObject({
      fillBy: "rule",
      instruction: "填招标公告上的项目名称",
    });
    expect(classify.read(project.folder).reviewKey).toBe(first.reviewKey);

    const [field] = readTemplateSummary(project.folder)!.fields;
    updateTemplateField(project.folder, field.id, { name: "招标项目名称" });
    const stale = classify.read(project.folder);
    expect(stale.reviewKey).not.toBe(first.reviewKey);
    expect(stale.suggestions).toBe("stale");
    expect(
      await classify.run(
        project.folder,
        classifyRequest(project, first.reviewKey!),
      ),
    ).toEqual({ status: "input_changed" });
  } finally {
    project.cleanup();
  }
});

test("同一时刻只允许一个运行，重复 id 直接返回已有结果", async () => {
  const project = await makeProject();
  try {
    const pending = deferred();
    const send = vi.fn<typeof completeText>().mockReturnValue(pending.promise);
    const classify = runner(project, send);
    const state = classify.read(project.folder);
    const request = classifyRequest(project, state.reviewKey!);
    const first = classify.run(project.folder, request);

    // 运行中记录可被活动任务统计读到，模式切换据此拒绝。
    expect(classify.list(project.folder).map((run) => run.status)).toEqual([
      "running",
    ]);
    expect(
      await classify.run(project.folder, { ...request, runId: randomUUID() }),
    ).toEqual({ status: "already_running" });

    pending.resolve(ok([suggestion(project)]));
    const stored = await first;
    expect(stored).toMatchObject({ status: "stored" });
    if (stored.status !== "stored") throw new Error("应已入库");
    expect(
      await classify.run(project.folder, {
        ...request,
        runId: stored.run.id,
      }),
    ).toMatchObject({ status: "stored", run: { status: "completed" } });
    expect(send).toHaveBeenCalledTimes(1);
  } finally {
    project.cleanup();
  }
});

test("取消运行只中止本次请求，不把孤儿任务记成完成", async () => {
  const project = await makeProject();
  try {
    const pending = deferred();
    const send = vi.fn<typeof completeText>().mockReturnValue(pending.promise);
    const classify = runner(project, send);
    const state = classify.read(project.folder);
    const request = classifyRequest(project, state.reviewKey!);
    const running = classify.run(project.folder, request);
    expect(classify.cancel(project.folder, request.runId)).toBe(true);
    expect(classify.cancel(project.folder, randomUUID())).toBe(false);
    pending.resolve(ok([suggestion(project)]));
    const result = await running;
    expect(result).toMatchObject({
      status: "stored",
      run: { status: "cancelled" },
    });
    expect(readTemplateSummary(project.folder)!.fields[0].version).toBe(1);
    expect(classify.read(project.folder).suggestions).toBe("none");
  } finally {
    project.cleanup();
  }
});

test("请求校验：设置版本不符、依据指纹不符、参数不合法", async () => {
  const project = await makeProject();
  try {
    const send = vi
      .fn<typeof completeText>()
      .mockResolvedValue(ok([suggestion(project)]));
    const classify = runner(project, send);
    const state = classify.read(project.folder);
    expect(
      await classify.run(project.folder, {
        ...classifyRequest(project, state.reviewKey!),
        settingsRevision: "0".repeat(64),
      }),
    ).toEqual({ status: "settings_changed" });
    expect(
      await classify.run(project.folder, {
        ...classifyRequest(project, state.reviewKey!),
        reviewKey: "a".repeat(64),
      }),
    ).toEqual({ status: "input_changed" });
    expect(
      await classify.run(project.folder, {
        ...classifyRequest(project, state.reviewKey!),
        runId: "不是 uuid",
      }),
    ).toEqual({ status: "invalid_request" });
    expect(send).not.toHaveBeenCalled();
  } finally {
    project.cleanup();
  }
});

test("传输失败与回显凭据都不落库，原因可查", async () => {
  const project = await makeProject();
  try {
    const classify = runner(
      project,
      vi.fn<typeof completeText>().mockResolvedValue({
        ok: false,
        reason: "timeout",
        elapsedMs: 9,
      }),
    );
    const state = classify.read(project.folder);
    const failed = await classify.run(
      project.folder,
      classifyRequest(project, state.reviewKey!),
    );
    expect(failed).toMatchObject({
      status: "stored",
      run: {
        status: "failed",
        failure: { phase: "transport", reason: "timeout" },
      },
    });

    const echoed = runner(
      project,
      vi.fn<typeof completeText>().mockResolvedValue({
        ok: true,
        content: "development-key",
        elapsedMs: 9,
      }),
    );
    const result = await echoed.run(
      project.folder,
      classifyRequest(project, state.reviewKey!),
    );
    expect(result).toMatchObject({
      status: "stored",
      run: {
        status: "failed",
        failure: { phase: "output", reason: "credential_echo" },
      },
    });
    expect(readTemplateSummary(project.folder)!.fields[0].version).toBe(1);
  } finally {
    project.cleanup();
  }
});

test("确认清单后拒绝新分类，已在途的分类也不能覆盖人工确认", async () => {
  const project = await makeProject();
  try {
    const pending = deferred();
    const send = vi.fn<typeof completeText>().mockReturnValue(pending.promise);
    const classify = runner(project, send);
    const key = classify.read(project.folder).reviewKey!;
    const running = classify.run(project.folder, classifyRequest(project, key));
    const confirmed = confirmTemplate(project.folder);
    pending.resolve(ok([suggestion(project)]));
    expect(await running).toMatchObject({ run: { status: "input_changed" } });
    expect(
      await classify.run(project.folder, classifyRequest(project, key)),
    ).toEqual({ status: "input_changed" });
    expect(send).toHaveBeenCalledTimes(1);
    expect(readTemplateSummary(project.folder)!.fields).toEqual(
      confirmed.fields,
    );
  } finally {
    project.cleanup();
  }
});

test("模型不能取消已有签章标记", async () => {
  const project = await makeProject();
  try {
    updateTemplateField(project.folder, suggestion(project).id, {
      signature: true,
    });
    const classify = runner(
      project,
      vi.fn<typeof completeText>().mockResolvedValue(ok([suggestion(project)])),
    );
    const key = classify.read(project.folder).reviewKey!;
    expect(
      await classify.run(project.folder, classifyRequest(project, key)),
    ).toMatchObject({ run: { status: "completed" } });
    expect(readTemplateSummary(project.folder)!.fields[0]).toMatchObject({
      signature: true,
      fillBy: "manual",
      required: true,
    });
  } finally {
    project.cleanup();
  }
});

test.each(["completed", "missing_field", "invalid_flag"])(
  "分批识别句中空位，全部成功才发布并保留末批失败原因（%s）",
  async (outcome) => {
    const complete = outcome === "completed";
    const project = await makeProject();
    try {
      const path = join(project.root, "长底稿.docx");
      await writeTemplateDraft(path, [
        "我方为（填写单位名称）",
        ...Array.from({ length: 48 }, (_, i) => "项目" + i),
      ]);
      const before = await importTemplateDraft(project.folder, path);
      expect(before.fields[0].name).toContain("待识别");
      const send = vi
        .fn<typeof completeText>()
        .mockImplementation(async (_, messages) => {
          const input = JSON.parse(messages[1].content).fields as {
            id: string;
          }[];
          expect(input[0].id).toBe("F1");
          if (outcome === "invalid_flag" && input.length === 1) {
            const field = suggestion(project, { id: input[0].id });
            return ok([{ ...field, signature: undefined }]);
          }
          return ok(
            !complete && input.length === 1
              ? []
              : input.map(({ id }) =>
                  suggestion(project, { id, discoveredName: "投标人" }),
                ),
          );
        });
      const classify = runner(project, send);
      const result = await classify.run(
        project.folder,
        classifyRequest(project, classify.read(project.folder).reviewKey!),
      );
      expect(send).toHaveBeenCalledTimes(2);
      expect(result).toMatchObject({
        run: { status: complete ? "completed" : "failed" },
      });
      const fields = readTemplateSummary(project.folder)!.fields;
      if (!complete) {
        expect(result).toMatchObject({
          run: { failure: { phase: "output", reason: outcome } },
        });
        expect(fields).toEqual(before.fields);
      } else {
        expect(fields[0].name).toBe("投标人");
        expect(fields[1].name).toBe("项目0");
        expect(classify.read(project.folder).suggestions).toBe("current");
      }
    } finally {
      project.cleanup();
    }
  },
);

test("仅有原文时 AI 能补出真实附件位置，跳过说明，重扫不重复也不失效", async () => {
  const project = await makeProject();
  try {
    const path = join(project.root, "附件底稿.docx");
    await writeTemplateDraft(path, [
      "附：单位负责人身份证复印件",
      "说明：签字须清晰",
    ]);
    const before = await importTemplateDraft(project.folder, path);
    expect(before.fields).toHaveLength(0);
    const send = vi
      .fn<typeof completeText>()
      .mockImplementation(async (_, messages) => {
        const input = JSON.parse(messages[1].content).fields as {
          id: string;
          context: string;
        }[];
        return ok(
          input.map((f) => ({
            id: f.id,
            kind: "attachment",
            fillBy: "ai",
            required: true,
            signature: false,
            ...(f.context.startsWith("附：")
              ? { discoveredName: "单位负责人身份证" }
              : {}),
          })),
        );
      });
    const classify = runner(project, send);
    const result = await classify.run(
      project.folder,
      classifyRequest(project, classify.read(project.folder).reviewKey!),
    );
    expect(result).toMatchObject({ run: { status: "completed", applied: 1 } });
    const summary = await rescanTemplateFields(project.folder);
    expect(summary.fields).toHaveLength(1);
    expect(summary.fields[0]).toMatchObject({
      name: "单位负责人身份证",
      kind: "attachment",
      status: "pending",
      context: "附：单位负责人身份证复印件：",
    });
    expect(classify.read(project.folder).suggestions).toBe("current");
  } finally {
    project.cleanup();
  }
});

test("重扫和重新分类只更新未人工改判的属性", async () => {
  const project = await makeProject();
  try {
    const first = suggestion(project);
    const send = vi.fn<typeof completeText>().mockResolvedValue(ok([first]));
    const classify = runner(project, send);
    const run = () =>
      classify.run(
        project.folder,
        classifyRequest(project, classify.read(project.folder).reviewKey!),
      );
    await run();
    updateTemplateField(project.folder, first.id, {
      fillBy: "manual",
      required: false,
      instruction: "按补遗核对",
      kind: "text",
    });
    await rescanTemplateFields(project.folder);
    send.mockResolvedValue(ok([{ ...first, kind: "select" }]));
    await run();
    expect(readTemplateSummary(project.folder)!.fields[0]).toMatchObject({
      kind: "select",
      fillBy: "manual",
      required: false,
      instruction: "按补遗核对",
    });
  } finally {
    project.cleanup();
  }
});

test("旧项目升级不会让重新分类覆盖已有定义", async () => {
  const project = await makeProject();
  try {
    const db = new DatabaseSync(join(project.folder, "project.db"));
    try {
      db.exec(
        "ALTER TABLE template_field DROP COLUMN manual_keys; UPDATE template_field SET version=2,instruction='之前核对过',fill_by='manual'; PRAGMA user_version=55",
      );
      migrateProject(db);
      migrateProject(db);
    } finally {
      db.close();
    }
    const classify = runner(
      project,
      vi.fn<typeof completeText>().mockResolvedValue(ok([suggestion(project)])),
    );
    await classify.run(
      project.folder,
      classifyRequest(project, classify.read(project.folder).reviewKey!),
    );
    expect(readTemplateSummary(project.folder)!.fields[0]).toMatchObject({
      instruction: "之前核对过",
      fillBy: "manual",
      required: false,
    });
  } finally {
    project.cleanup();
  }
});
