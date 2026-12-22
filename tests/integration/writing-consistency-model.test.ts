import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import type { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
import { TextModelSettingsStore } from "../../apps/desktop/src/main/infra/config/text-model-settings";
import { ConsistencyModelRunner } from "../../apps/desktop/src/main/modules/writing/consistency-model-runner";
import { readWritingConsistency } from "../../apps/desktop/src/main/modules/writing/consistency-ledger";
import { dismissFinishedTasks } from "../../apps/desktop/src/main/modules/writing/dismiss-finished-tasks";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import {
  adoptSectionCandidate,
  generateSectionCandidate,
  readSectionDraft,
  saveSectionBodyEdit,
} from "../../apps/desktop/src/main/modules/writing/section-draft";
import {
  deferred,
  prepareWritingProject,
  type Completion,
} from "./support/writing-project";

function adopt(folder: string, chapterId: string) {
  const review = readSectionDraft(folder, chapterId).review;
  if (review.status !== "ready") throw new Error("样本小节应可起草");
  return adoptSectionCandidate(
    folder,
    chapterId,
    generateSectionCandidate(folder, chapterId, review.basisKey).id,
    null,
  );
}

const prose = [
  "本项目采购人为测试管网中心。",
  "我方承诺自开工通知之日起十八个月完成全部巡检。",
  "采购人：其他管网中心。",
];

function draft(paragraphs = prose) {
  return (folder: string, chapterId: string) => {
    const adopted = adopt(folder, chapterId);
    saveSectionBodyEdit(folder, chapterId, {
      expectedBodyId: adopted.body.id,
      paragraphs,
    });
  };
}

function modelReply(issues: unknown[]): Completion {
  return {
    ok: true,
    content: JSON.stringify({ issues }),
    elapsedMs: 12,
    usage: { inputTokens: 10, outputTokens: 20 },
  };
}

const accepted = {
  chapterId: "chapter-1",
  subject: "服务期限",
  found: "十八个月",
  excerpt: "我方承诺自开工通知之日起十八个月完成全部巡检。",
};

test("模型识别的散文冲突逐条按材料复核后才采用", async () => {
  const project = await prepareWritingProject();
  try {
    const [a] = project.chapters;
    draft()(project.folder, a);
    const send = vi.fn<typeof completeText>().mockResolvedValue(
      modelReply([
        accepted,
        // 与台账同口径，程序判为一致。
        {
          chapterId: "chapter-1",
          subject: "采购人",
          found: "测试管网中心",
          excerpt: "本项目采购人为测试管网中心。",
        },
        // 程序已按同一处原文报出，不重复列出。
        {
          chapterId: "chapter-1",
          subject: "采购人",
          found: "其他管网中心",
          excerpt: "采购人：其他管网中心。",
        },
        // 摘录不在送检正文里，模型凭空编造。
        {
          chapterId: "chapter-1",
          subject: "服务期限",
          found: "二十四个月",
          excerpt: "本项目服务周期为二十四个月。",
        },
      ]),
    );
    const runner = new ConsistencyModelRunner(project.config, send);
    const before = runner.read(project.folder);
    expect(before.basis).toBe("ready");
    expect(before.findings).toBe("none");
    expect(before.latest).toBeNull();
    expect(before.basisKey).toMatch(/^[a-f0-9]{64}$/);
    expect(before.issues).toEqual([]);

    const result = await runner.run(project.folder, {
      runId: randomUUID(),
      reviewKey: before.basisKey!,
      settingsRevision: project.settingsRevision,
    });
    expect(result).toMatchObject({
      status: "stored",
      run: { status: "completed", model: "test-model" },
    });

    // 材料只含台账与已采用正文，不含凭据，也不含标注了联系方式的条目。
    const material = send.mock.calls[0][1][1].content;
    expect(material).toContain("自开工通知之日起十二个月");
    expect(material).not.toContain("010-00000001");
    expect(material).not.toContain("development-key");

    const state = runner.read(project.folder);
    expect(state.findings).toBe("current");
    expect(state.excludedSensitive).toBe(1);
    expect(
      state.issues.map(
        ({ subject, expected, expectedOrigin, found, chapterId, excerpt }) => ({
          subject,
          expected,
          expectedOrigin,
          found,
          chapterId,
          excerpt,
        }),
      ),
    ).toEqual([
      {
        subject: "服务期限",
        expected: "自开工通知之日起十二个月",
        expectedOrigin: "fact",
        found: "十八个月",
        chapterId: a,
        excerpt: accepted.excerpt,
      },
    ]);
    expect(state.issues[0].id).toMatch(/^[a-f0-9]{16}$/);
    expect(state.issues[0].title).toBeTruthy();

    // 程序核对不受模型结果影响，仍只认「标签：值」式陈述。
    expect(
      readWritingConsistency(project.folder).issues.map(
        ({ subject, found }) => [subject, found],
      ),
    ).toEqual([["采购人", "其他管网中心"]]);
  } finally {
    project.cleanup();
  }
});

test("正文变化后旧结果不再适用", async () => {
  const project = await prepareWritingProject();
  try {
    const [a] = project.chapters;
    draft()(project.folder, a);
    const runner = new ConsistencyModelRunner(
      project.config,
      vi.fn<typeof completeText>().mockResolvedValue(modelReply([accepted])),
    );
    const before = runner.read(project.folder);
    await runner.run(project.folder, {
      runId: randomUUID(),
      reviewKey: before.basisKey!,
      settingsRevision: project.settingsRevision,
    });
    expect(runner.read(project.folder).findings).toBe("current");

    draft(["采购人：测试管网中心。"])(project.folder, a);
    const changed = runner.read(project.folder);
    expect(changed.findings).toBe("stale");
    expect(changed.basisKey).not.toBe(before.basisKey);
    expect(changed.issues).toEqual([]);
  } finally {
    project.cleanup();
  }
});

test("输出不合法、凭据回显和敏感内容都不产生冲突", async () => {
  const project = await prepareWritingProject();
  try {
    const [a] = project.chapters;
    draft()(project.folder, a);
    const basisKey = new ConsistencyModelRunner(project.config).read(
      project.folder,
    ).basisKey!;

    const cases = [
      {
        content: JSON.stringify({
          issues: [{ ...accepted, chapterId: "chapter-9" }],
        }),
        reason: "chapter",
      },
      {
        content: JSON.stringify({
          issues: [{ ...accepted, subject: "联系电话" }],
        }),
        reason: "subject",
      },
      {
        content: JSON.stringify({
          issues: [{ ...accepted, found: "development-key" }],
        }),
        reason: "credential_echo",
      },
      {
        content: JSON.stringify({
          issues: [{ ...accepted, excerpt: "联系电话：13800138000" }],
        }),
        reason: "sensitive_output",
      },
    ];
    for (const { content, reason } of cases) {
      const runner = new ConsistencyModelRunner(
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
    const rejected = new ConsistencyModelRunner(project.config).read(
      project.folder,
    );
    expect(rejected.findings).toBe("none");
    expect(rejected.issues).toEqual([]);
  } finally {
    project.cleanup();
  }
});

test("请求无效、依据不符和设置变更时都不发送", async () => {
  const project = await prepareWritingProject();
  try {
    const [a] = project.chapters;
    draft()(project.folder, a);
    const send = vi.fn<typeof completeText>();
    const runner = new ConsistencyModelRunner(project.config, send);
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

test("目录未确认或没有可核对的正文时不发送", async () => {
  const root = mkdtempSync(join(tmpdir(), "consistency-model-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("未确认目录");
    const config = new TextModelSettingsStore(join(root, "test-config"));
    const send = vi.fn<typeof completeText>();
    const runner = new ConsistencyModelRunner(config, send);
    const folder = store.projectFolder(id);

    expect(runner.read(folder)).toMatchObject({
      basis: "outline_required",
      basisKey: null,
      findings: "none",
      excludedSensitive: 0,
    });
    expect(
      await runner.run(folder, {
        runId: randomUUID(),
        reviewKey: "0".repeat(64),
        settingsRevision: "0".repeat(64),
      }),
    ).toEqual({ status: "outline_required" });

    const project = await prepareWritingProject();
    try {
      const empty = new ConsistencyModelRunner(project.config, send);
      expect(empty.read(project.folder).basis).toBe("no_sections");
      expect(
        await empty.run(project.folder, {
          runId: randomUUID(),
          reviewKey: "0".repeat(64),
          settingsRevision: project.settingsRevision,
        }),
      ).toEqual({ status: "no_sections" });
    } finally {
      project.cleanup();
    }
    expect(send).not.toHaveBeenCalled();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("运行中的请求可取消，重复运行被拒绝，副本里记为中断", async () => {
  const project = await prepareWritingProject();
  try {
    const [a] = project.chapters;
    draft()(project.folder, a);
    const pending = deferred();
    const runner = new ConsistencyModelRunner(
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
    expect(runner.list(store.projectFolder(copy.id), copy.id)).toMatchObject([
      { id: runId, status: "interrupted" },
    ]);

    expect(runner.cancel(project.folder, runId)).toBe(true);
    pending.resolve(modelReply([accepted]));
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

test("已完成的核对可从任务列表清理，记录仍保留", async () => {
  const project = await prepareWritingProject();
  try {
    const [a] = project.chapters;
    draft()(project.folder, a);
    const runner = new ConsistencyModelRunner(
      project.config,
      vi.fn<typeof completeText>().mockResolvedValue(modelReply([accepted])),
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
