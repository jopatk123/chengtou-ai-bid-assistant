import { randomUUID } from "node:crypto";
import { expect, test, vi } from "vitest";
import type { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
import { OutlineReviewAiRunner } from "../../apps/desktop/src/main/modules/outline/outline-review-ai-runner";
import {
  readOutlineReview,
  saveOutlineReviewDisposition,
} from "../../apps/desktop/src/main/modules/outline/outline-review";
import { confirmSuboutline } from "../../apps/desktop/src/main/modules/outline/suboutline";
import { dismissFinishedTasks } from "../../apps/desktop/src/main/modules/writing/dismiss-finished-tasks";
import { readOutlineSelection } from "../../apps/desktop/src/main/modules/outline/outline-confirmation";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import {
  deferred,
  prepareWritingProject,
  type Completion,
} from "./support/writing-project";

function reply(issues: unknown[]): Completion {
  return {
    ok: true,
    content: JSON.stringify({ issues }),
    elapsedMs: 12,
    usage: { inputTokens: 10, outputTokens: 20 },
  };
}

function runner(project: Awaited<ReturnType<typeof prepareWritingProject>>) {
  return new OutlineReviewAiRunner(
    project.config,
    vi.fn<typeof completeText>().mockResolvedValue(reply([])),
  );
}

test("AI 检查意见并入审核列表，可逐条处理", async () => {
  const project = await prepareWritingProject();
  try {
    const [a] = project.chapters;
    const send = vi.fn<typeof completeText>().mockResolvedValue(
      reply([
        {
          code: "ai_near_duplicate",
          severity: "suggestion",
          nodeId: a,
          message: "与同级章节内容相近。",
          proposal: "收窄为本章独有的技术做法。",
        },
        {
          code: "ai_structure",
          severity: "warning",
          message: "缺少节能改造小节。",
        },
      ]),
    );
    const review = new OutlineReviewAiRunner(project.config, send);
    const before = review.read(project.folder);
    expect(before.findings).toBe("none");
    expect(before.basisKey).toMatch(/^[a-f0-9]{64}$/);

    const result = await review.run(project.folder, {
      runId: randomUUID(),
      reviewKey: before.basisKey!,
      settingsRevision: project.settingsRevision,
    });
    expect(result).toMatchObject({
      status: "stored",
      run: { status: "completed" },
    });
    expect(send.mock.calls[0][1][1].content).toContain("programIssues");

    const state = readOutlineReview(project.folder);
    if (state.status !== "ready") throw new Error("样本目录应可审核");
    const aiIssues = state.issues.filter(({ checker }) => checker === "ai");
    expect(
      aiIssues.map(({ code, severity, nodeId, number, title, message }) => ({
        code,
        severity,
        nodeId,
        number,
        title,
        message,
      })),
    ).toEqual([
      {
        code: "ai_near_duplicate",
        severity: "suggestion",
        nodeId: a,
        number: "1",
        title: expect.any(String),
        message: "与同级章节内容相近。",
      },
      {
        code: "ai_structure",
        severity: "warning",
        nodeId: undefined,
        number: undefined,
        title: undefined,
        message: "缺少节能改造小节。",
      },
    ]);
    expect(
      state.issues.filter(({ checker }) => checker === "program"),
    ).toHaveLength(2);
    expect(review.read(project.folder)).toMatchObject({
      findings: "current",
      model: "test-model",
    });

    const handled = saveOutlineReviewDisposition(project.folder, {
      issueId: aiIssues[0].id,
      disposition: "ignored",
      reason: "招标格式已固定章节顺序",
    });
    expect(
      handled.issues.find(({ id }) => id === aiIssues[0].id),
    ).toMatchObject({
      disposition: "ignored",
      ignoreReason: "招标格式已固定章节顺序",
    });
  } finally {
    project.cleanup();
  }
});

test("目录变化后旧 AI 意见不再适用，重新检查后按新依据记录", async () => {
  const project = await prepareWritingProject();
  try {
    const [a] = project.chapters;
    const send = vi
      .fn<typeof completeText>()
      .mockResolvedValueOnce(
        reply([
          {
            code: "ai_structure",
            severity: "warning",
            nodeId: a,
            message: "本章缺少写作小节。",
          },
        ]),
      )
      .mockResolvedValueOnce(
        reply([
          {
            code: "ai_structure",
            severity: "warning",
            nodeId: a,
            message: "本章小节与评分响应不匹配。",
          },
        ]),
      );
    const review = new OutlineReviewAiRunner(project.config, send);
    const first = review.read(project.folder);
    await review.run(project.folder, {
      runId: randomUUID(),
      reviewKey: first.basisKey!,
      settingsRevision: project.settingsRevision,
    });
    const before = readOutlineReview(project.folder);
    if (before.status !== "ready") throw new Error("样本目录应可审核");
    const aiIssue = before.issues.find(({ checker }) => checker === "ai")!;
    saveOutlineReviewDisposition(project.folder, {
      issueId: aiIssue.id,
      disposition: "adopted",
    });

    const confirmation = readOutlineSelection(project.folder).confirmation!;
    expect(
      confirmSuboutline(project.folder, a, {
        outlineConfirmationId: confirmation.id,
        expectedSnapshotId: null,
        nodes: [{ title: "巡检制度与频次", children: [] }],
      }).status,
    ).toBe("saved");

    expect(review.read(project.folder)).toMatchObject({
      findings: "stale",
      latest: { status: "completed" },
    });
    const changed = readOutlineReview(project.folder);
    if (changed.status !== "ready") throw new Error("补充子目录后应仍可审核");
    expect(changed.issues.some(({ checker }) => checker === "ai")).toBe(false);

    const second = review.read(project.folder);
    await review.run(project.folder, {
      runId: randomUUID(),
      reviewKey: second.basisKey!,
      settingsRevision: project.settingsRevision,
    });
    expect(review.read(project.folder).findings).toBe("current");
    // 处理记录只保留仍存在的意见，旧依据的记录在下一次处理时清理。
    const latest = readOutlineReview(project.folder);
    if (latest.status !== "ready") throw new Error("样本目录应可审核");
    expect(
      latest.issues
        .filter(({ checker }) => checker === "ai")
        .map(({ message }) => message),
    ).toEqual(["本章小节与评分响应不匹配。"]);
    saveOutlineReviewDisposition(project.folder, {
      issueId: latest.issues[0].id,
      disposition: "adopted",
    });
    const handled = readOutlineReview(project.folder);
    if (handled.status !== "ready") throw new Error("样本目录应可审核");
    expect(
      handled.issues.filter(({ disposition }) => disposition === "adopted"),
    ).toHaveLength(1);
  } finally {
    project.cleanup();
  }
});

test("输出不合法、凭据回显和设置变化都不产生意见", async () => {
  const project = await prepareWritingProject();
  try {
    const [a] = project.chapters;
    const review = runner(project);
    const basisKey = review.read(project.folder).basisKey!;

    const invalid = new OutlineReviewAiRunner(
      project.config,
      vi.fn<typeof completeText>().mockResolvedValue(
        reply([
          {
            code: "ai_structure",
            severity: "warning",
            nodeId: "missing-node",
            message: "指向不存在的章节。",
          },
        ]),
      ),
    );
    const rejected = await invalid.run(project.folder, {
      runId: randomUUID(),
      reviewKey: basisKey,
      settingsRevision: project.settingsRevision,
    });
    expect(rejected).toMatchObject({
      status: "stored",
      run: {
        status: "failed",
        failure: { phase: "output", reason: "node" },
      },
    });
    expect(readOutlineReview(project.folder).issues).toHaveLength(2);

    const echoed = new OutlineReviewAiRunner(
      project.config,
      vi.fn<typeof completeText>().mockResolvedValue({
        ok: true,
        content: JSON.stringify({
          issues: [
            {
              code: "ai_structure",
              severity: "warning",
              nodeId: a,
              message: "development-key",
            },
          ],
        }),
        elapsedMs: 5,
      }),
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

    expect(
      await review.run(project.folder, {
        runId: randomUUID(),
        reviewKey: basisKey,
        settingsRevision: "0".repeat(64),
      }),
    ).toEqual({ status: "settings_changed" });
    expect(
      await review.run(project.folder, {
        runId: randomUUID(),
        reviewKey: "0".repeat(64),
        settingsRevision: project.settingsRevision,
      }),
    ).toEqual({ status: "input_changed" });
    expect(
      await review.run(project.folder, {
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
    const review = new OutlineReviewAiRunner(
      project.config,
      vi.fn<typeof completeText>().mockReturnValue(pending.promise),
    );
    const basisKey = review.read(project.folder).basisKey!;
    const runId = randomUUID();
    const running = review.run(project.folder, {
      runId,
      reviewKey: basisKey,
      settingsRevision: project.settingsRevision,
    });
    expect(review.read(project.folder).latest?.status).toBe("running");
    expect(
      await review.run(project.folder, {
        runId: randomUUID(),
        reviewKey: basisKey,
        settingsRevision: project.settingsRevision,
      }),
    ).toEqual({ status: "already_running" });
    expect(review.list(project.folder, project.id)).toMatchObject([
      { id: runId, status: "running", projectName: "批量写作测试" },
    ]);

    // 副本没有 worker 接手，仍在运行的请求在副本里直接记为中断。
    const store = new ProjectStore(project.root);
    const copy = store.copy(project.id);
    const copied = new OutlineReviewAiRunner(project.config);
    expect(copied.list(store.projectFolder(copy.id), copy.id)).toMatchObject([
      { id: runId, status: "interrupted" },
    ]);

    expect(review.cancel(project.folder, runId)).toBe(true);
    pending.resolve(reply([]));
    expect(await running).toMatchObject({
      status: "stored",
      run: { status: "cancelled" },
    });
    expect(review.cancel(project.folder, runId)).toBe(false);
  } finally {
    project.cleanup();
  }
});

test("已完成的检查可从任务列表清理，记录仍保留", async () => {
  const project = await prepareWritingProject();
  try {
    const review = runner(project);
    const basisKey = review.read(project.folder).basisKey!;
    await review.run(project.folder, {
      runId: randomUUID(),
      reviewKey: basisKey,
      settingsRevision: project.settingsRevision,
    });
    expect(
      review.list(project.folder, project.id)[0].dismissedAt,
    ).toBeUndefined();

    expect(dismissFinishedTasks(project.folder)).toBe(1);
    const [task] = review.list(project.folder, project.id);
    expect(task.dismissedAt).toBeTruthy();
    expect(review.read(project.folder).findings).toBe("current");
  } finally {
    project.cleanup();
  }
});
