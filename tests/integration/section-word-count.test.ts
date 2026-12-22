import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { countSectionText } from "@chengtou/contracts";
import { expect, test } from "vitest";
import { readWritingWordCount } from "../../apps/desktop/src/main/modules/writing/section-word-count";
import { readSectionWritingPlan } from "../../apps/desktop/src/main/modules/writing/section-plan";
import {
  readOutlineScoreMappings,
  saveOutlineScoreMapping,
} from "../../apps/desktop/src/main/modules/outline/outline-score-mapping";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import {
  adoptSectionCandidate,
  generateSectionCandidate,
  readSectionDraft,
  saveSectionBodyEdit,
} from "../../apps/desktop/src/main/modules/writing/section-draft";
import { prepareWritingProject } from "./support/writing-project";

function basisKey(folder: string, chapterId: string) {
  const review = readSectionDraft(folder, chapterId).review;
  if (review.status !== "ready") throw new Error("样本小节应可起草");
  return review.basisKey;
}

test("全文统计只计已采用且未待复核的正文，并对照当前有效计划", async () => {
  const project = await prepareWritingProject();
  try {
    const [a, b] = project.chapters;
    const targetA = readSectionWritingPlan(project.folder, a).saved!.plan
      .targetWords;
    const targetB = readSectionWritingPlan(project.folder, b).saved!.plan
      .targetWords;

    const empty = readWritingWordCount(project.folder);
    expect(
      empty.sections.map(({ chapterId, status }) => [chapterId, status]),
    ).toEqual([
      [a, "missing"],
      [b, "missing"],
    ]);
    expect(empty.sections.map(({ words }) => words)).toEqual([null, null]);
    expect(empty.sections.map(({ targetWords }) => targetWords)).toEqual([
      targetA,
      targetB,
    ]);
    expect(empty.totalWords).toBe(0);
    expect(empty.totalTargetWords).toBe(targetA + targetB);

    const candidate = generateSectionCandidate(
      project.folder,
      a,
      basisKey(project.folder, a),
    );
    expect(readWritingWordCount(project.folder).sections[0]).toMatchObject({
      status: "missing",
      words: null,
    });

    const adopted = adoptSectionCandidate(
      project.folder,
      a,
      candidate.id,
      null,
    );
    const counted = readWritingWordCount(project.folder);
    const adoptedWords = countSectionText(adopted.body.paragraphs);
    expect(adoptedWords).toBeGreaterThan(0);
    expect(counted.sections[0]).toMatchObject({
      chapterId: a,
      status: "counted",
      words: adoptedWords,
      targetWords: targetA,
    });
    expect(counted.sections[1]).toMatchObject({
      status: "missing",
      words: null,
    });
    expect(counted.totalWords).toBe(adoptedWords);

    const edited = saveSectionBodyEdit(project.folder, a, {
      expectedBodyId: adopted.body.id,
      paragraphs: ["服务期限 24 个月，按 ISO 9001 认证执行。"],
    });
    const after = readWritingWordCount(project.folder);
    expect(after.sections[0].words).toBe(
      countSectionText(edited.body.paragraphs),
    );
    expect(after.totalWords).toBe(after.sections[0].words);
  } finally {
    project.cleanup();
  }
});

test("目录待复核后正文和计划都不计入合计", async () => {
  const project = await prepareWritingProject();
  try {
    const [a, b] = project.chapters;
    adoptSectionCandidate(
      project.folder,
      a,
      generateSectionCandidate(project.folder, a, basisKey(project.folder, a))
        .id,
      null,
    );
    expect(readWritingWordCount(project.folder).totalWords).toBeGreaterThan(0);

    const { basisKey: mappingBasis } = readOutlineScoreMappings(
      project.folder,
    )!;
    saveOutlineScoreMapping(project.folder, {
      basisKey: mappingBasis,
      scoreId: "inspection",
      decision: { kind: "chapter", chapterId: b },
    });

    const stale = readWritingWordCount(project.folder);
    expect(
      stale.sections.map(({ status, words, targetWords }) => [
        status,
        words,
        targetWords,
      ]),
    ).toEqual([
      ["stale", null, null],
      ["missing", null, null],
    ]);
    expect(stale.totalWords).toBe(0);
    expect(stale.totalTargetWords).toBe(0);
  } finally {
    project.cleanup();
  }
});

test("尚未确认目录时不统计任何小节", () => {
  const root = mkdtempSync(join(tmpdir(), "word-count-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("未确认目录");
    expect(readWritingWordCount(store.projectFolder(id))).toEqual({
      sections: [],
      totalWords: 0,
      totalTargetWords: 0,
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
