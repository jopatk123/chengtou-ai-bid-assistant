import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { readWritingConsistency } from "../../apps/desktop/src/main/modules/writing/consistency-ledger";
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

function adopt(folder: string, chapterId: string) {
  return adoptSectionCandidate(
    folder,
    chapterId,
    generateSectionCandidate(folder, chapterId, basisKey(folder, chapterId)).id,
    null,
  );
}

test("台账只取已确认解析和事实，候选与未写小节不参与核对", async () => {
  const project = await prepareWritingProject();
  try {
    const [a] = project.chapters;
    const empty = readWritingConsistency(project.folder);
    expect(empty.ledger).toEqual([
      { subject: "项目编号", expected: "LOT-B", origin: "analysis" },
      { subject: "采购人", expected: "测试管网中心", origin: "analysis" },
      { subject: "联系人", expected: "采购联络员", origin: "analysis" },
      { subject: "联系电话", expected: "010-00000001", origin: "analysis" },
      {
        subject: "服务期限",
        expected: "自开工通知之日起十二个月",
        origin: "fact",
      },
    ]);
    expect(empty.issues).toEqual([]);
    expect(empty.checkedSections).toBe(0);
    expect(empty.totalSections).toBe(2);

    generateSectionCandidate(project.folder, a, basisKey(project.folder, a));
    expect(readWritingConsistency(project.folder).checkedSections).toBe(0);

    adopt(project.folder, a);
    const checked = readWritingConsistency(project.folder);
    expect(checked.checkedSections).toBe(1);
    expect(checked.issues).toEqual([]);
  } finally {
    project.cleanup();
  }
});

test("正文与台账口径不一致时逐条列出并定位到章节", async () => {
  const project = await prepareWritingProject();
  try {
    const [a, b] = project.chapters;
    const adopted = adopt(project.folder, a);
    saveSectionBodyEdit(project.folder, a, {
      expectedBodyId: adopted.body.id,
      paragraphs: [
        "采购人：测试管网中心，联系电话：010-00000001。",
        "本项目采购人：其他管网中心，联系电话：010-99999999。",
      ],
    });

    const state = readWritingConsistency(project.folder);
    expect(state.checkedSections).toBe(1);
    expect(
      state.issues.map(({ subject, expected, found, chapterId, excerpt }) => [
        subject,
        expected,
        found,
        chapterId,
        excerpt,
      ]),
    ).toEqual([
      ["采购人", "测试管网中心", "其他管网中心", a, "采购人：其他管网中心"],
      ["联系电话", "010-00000001", "010-99999999", a, "联系电话：010-99999999"],
    ]);
    for (const issue of state.issues) {
      expect(issue.expectedOrigin).toBe("analysis");
      expect(issue.title).toBe(adopted.candidate.chapterTitle);
      expect(issue.id).toMatch(/^[a-f0-9]{16}$/);
    }
    expect(readSectionDraft(project.folder, b).adopted).toBeNull();
  } finally {
    project.cleanup();
  }
});

test("目录待复核后不再核对正文", async () => {
  const project = await prepareWritingProject();
  try {
    const [a, b] = project.chapters;
    const adopted = adopt(project.folder, a);
    saveSectionBodyEdit(project.folder, a, {
      expectedBodyId: adopted.body.id,
      paragraphs: ["采购人：其他管网中心。"],
    });
    expect(readWritingConsistency(project.folder).issues).toHaveLength(1);

    const { basisKey: mappingBasis } = readOutlineScoreMappings(
      project.folder,
    )!;
    saveOutlineScoreMapping(project.folder, {
      basisKey: mappingBasis,
      scoreId: "inspection",
      decision: { kind: "chapter", chapterId: b },
    });

    const stale = readWritingConsistency(project.folder);
    expect(stale.checkedSections).toBe(0);
    expect(stale.issues).toEqual([]);
    expect(stale.totalSections).toBe(2);
  } finally {
    project.cleanup();
  }
});

test("尚未确认目录时返回空台账", () => {
  const root = mkdtempSync(join(tmpdir(), "writing-consistency-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("未确认目录");
    expect(readWritingConsistency(store.projectFolder(id))).toEqual({
      ledger: [],
      issues: [],
      checkedSections: 0,
      totalSections: 0,
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
