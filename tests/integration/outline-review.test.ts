import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import {
  readOutlineReview,
  saveOutlineReviewDisposition,
} from "../../apps/desktop/src/main/modules/outline/outline-review";
import { confirmSuboutline } from "../../apps/desktop/src/main/modules/outline/suboutline";
import { readOutlineSelection } from "../../apps/desktop/src/main/modules/outline/outline-confirmation";
import {
  readOutlineScoreMappings,
  saveOutlineScoreMapping,
} from "../../apps/desktop/src/main/modules/outline/outline-score-mapping";
import { prepareWritingProject } from "./support/writing-project";

function dispositionRows(folder: string) {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    return db
      .prepare(
        "SELECT issue_id,disposition,reason FROM outline_review_disposition",
      )
      .all();
  } finally {
    db.close();
  }
}

test("目录审核列出程序检查意见并逐条记录处理结果", async () => {
  const project = await prepareWritingProject();
  try {
    const [a, b] = project.chapters;
    const ready = readOutlineReview(project.folder);
    if (ready.status !== "ready") throw new Error("样本目录应可审核");
    expect(
      ready.issues.map(({ code, severity, nodeId, disposition }) => ({
        code,
        severity,
        nodeId,
        disposition,
      })),
    ).toEqual([
      {
        code: "chapter_without_sections",
        severity: "warning",
        nodeId: a,
        disposition: "open",
      },
      {
        code: "chapter_without_sections",
        severity: "warning",
        nodeId: b,
        disposition: "open",
      },
    ]);

    const [first, second] = ready.issues;
    const adopted = saveOutlineReviewDisposition(project.folder, {
      issueId: first.id,
      disposition: "adopted",
    });
    expect(adopted.issues[0].disposition).toBe("adopted");
    expect(adopted.issues[0].handledAt).toBeTruthy();
    expect(adopted.issues[0].ignoreReason).toBeUndefined();

    const ignored = saveOutlineReviewDisposition(project.folder, {
      issueId: second.id,
      disposition: "ignored",
      reason: "  本章按整章写作 ",
    });
    expect(ignored.issues[1].disposition).toBe("ignored");
    expect(ignored.issues[1].ignoreReason).toBe("本章按整章写作");
    expect(dispositionRows(project.folder)).toHaveLength(2);

    const reopened = saveOutlineReviewDisposition(project.folder, {
      issueId: first.id,
      disposition: "open",
    });
    expect(reopened.issues[0].disposition).toBe("open");
    expect(reopened.issues[0].handledAt).toBeUndefined();
    expect(dispositionRows(project.folder)).toHaveLength(1);

    expect(() =>
      saveOutlineReviewDisposition(project.folder, {
        issueId: second.id,
        disposition: "ignored",
        reason: "   ",
      }),
    ).toThrow("忽略审核意见时须填写理由。");
    expect(() =>
      saveOutlineReviewDisposition(project.folder, {
        issueId: "missing-issue",
        disposition: "adopted",
      }),
    ).toThrow("该审核意见已不适用，请重新审核。");
  } finally {
    project.cleanup();
  }
});

test("目录变化后意见重新核对，已消失的意见不留处理记录", async () => {
  const project = await prepareWritingProject();
  try {
    const [a, b] = project.chapters;
    const ready = readOutlineReview(project.folder);
    if (ready.status !== "ready") throw new Error("样本目录应可审核");
    const [first, second] = ready.issues;
    saveOutlineReviewDisposition(project.folder, {
      issueId: first.id,
      disposition: "adopted",
    });
    saveOutlineReviewDisposition(project.folder, {
      issueId: second.id,
      disposition: "ignored",
      reason: "本章按整章写作",
    });

    const confirmation = readOutlineSelection(project.folder).confirmation!;
    const saved = confirmSuboutline(project.folder, a, {
      outlineConfirmationId: confirmation.id,
      expectedSnapshotId: null,
      nodes: [{ title: "巡检制度与频次", children: [] }],
    });
    expect(saved.status).toBe("saved");

    const afterSuboutline = readOutlineReview(project.folder);
    if (afterSuboutline.status !== "ready")
      throw new Error("补充子目录后应仍可审核");
    expect(afterSuboutline.issues.map(({ nodeId }) => nodeId)).toEqual([b]);
    expect(afterSuboutline.issues[0].disposition).toBe("ignored");
    // 读取不写库：已消失意见的记录留到下一次处理时清理。
    expect(
      dispositionRows(project.folder)
        .map((row) => row.issue_id)
        .sort(),
    ).toEqual([first.id, second.id].sort());

    saveOutlineReviewDisposition(project.folder, {
      issueId: second.id,
      disposition: "adopted",
    });
    expect(dispositionRows(project.folder).map((row) => row.issue_id)).toEqual([
      second.id,
    ]);

    const basisKey = readOutlineScoreMappings(project.folder)!.basisKey;
    saveOutlineScoreMapping(project.folder, {
      basisKey,
      scoreId: "inspection",
      decision: null,
    });
    expect(readOutlineReview(project.folder).status).toBe("stale");
  } finally {
    project.cleanup();
  }
});
