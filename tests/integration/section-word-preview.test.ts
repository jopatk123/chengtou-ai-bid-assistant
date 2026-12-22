import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import JSZip from "jszip";
import { expect, test } from "vitest";
import {
  buildSectionWordPreview,
  writeSectionWordPreview,
} from "../../apps/desktop/src/main/modules/writing/section-word-preview";
import { readSectionDraft } from "../../apps/desktop/src/main/modules/writing/section-draft";
import {
  adoptSectionCandidate,
  generateSectionCandidate,
} from "../../apps/desktop/src/main/modules/writing/section-draft";
import {
  runModelBody,
  saveFigurePlan,
  prepareWritingProject,
} from "./support/writing-project";

test("单节预览只排这一节，采用正文后才生成", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterA, chapterB] = project.chapters;
    expect(await buildSectionWordPreview(project.folder, chapterA)).toEqual({
      status: "no_body",
    });

    const draft = readSectionDraft(project.folder, chapterA);
    if (draft.review.status !== "ready") throw new Error("小节应可起草");
    const candidate = generateSectionCandidate(
      project.folder,
      chapterA,
      draft.review.basisKey,
    );
    adoptSectionCandidate(project.folder, chapterA, candidate.id);

    const preview = await buildSectionWordPreview(project.folder, chapterA);
    if (preview.status !== "ready") throw new Error("采用正文后应可预览");
    expect(preview.fileName).toBe("巡检实施方案-预览.docx");
    const zip = await JSZip.loadAsync(preview.contents, { checkCRC32: true });
    const document = await zip.file("word/document.xml")!.async("string");
    // 只有这一节的标题和正文，不带同项目其它章节。
    expect(document).toContain("巡检实施方案");
    expect(document).toContain("本项目服务期限");
    expect(document).not.toContain("【待复核】");
    expect(document).not.toContain("尚未修改");

    // 没有采用正文的小节不给预览，也不会凭空生成一节空正文。
    expect(await buildSectionWordPreview(project.folder, chapterB)).toEqual({
      status: "no_body",
    });
    // 不在写作目录里的编号直接拒绝。
    expect(
      await buildSectionWordPreview(project.folder, "not-a-chapter"),
    ).toEqual({ status: "chapter_excluded" });
  } finally {
    project.cleanup();
  }
});

test("预览件写进项目 previews 目录，同一节重复预览覆盖同一个文件", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterA] = project.chapters;
    const draft = readSectionDraft(project.folder, chapterA);
    if (draft.review.status !== "ready") throw new Error("小节应可起草");
    const candidate = generateSectionCandidate(
      project.folder,
      chapterA,
      draft.review.basisKey,
    );
    adoptSectionCandidate(project.folder, chapterA, candidate.id);

    const preview = await buildSectionWordPreview(project.folder, chapterA);
    if (preview.status !== "ready") throw new Error("采用正文后应可预览");
    const first = writeSectionWordPreview(
      project.folder,
      chapterA,
      preview.contents,
    );
    expect(first.startsWith(join(project.folder, "previews"))).toBe(true);
    expect(first).toMatch(/previews[/\\][0-9a-f]{16}\.docx$/);
    const again = writeSectionWordPreview(
      project.folder,
      chapterA,
      preview.contents,
    );
    expect(again).toBe(first);
    expect(readFileSync(first).subarray(0, 2).toString()).toBe("PK");
    expect(statSync(first).size).toBe(preview.contents.length);
    // 章节编号再怪也只落在 previews 目录里，不会拼出上层路径。
    const even = writeSectionWordPreview(
      project.folder,
      "../../escape",
      preview.contents,
    );
    expect(even.startsWith(join(project.folder, "previews"))).toBe(true);
    expect(() =>
      writeSectionWordPreview(project.folder, "", preview.contents),
    ).toThrow("章节编号无效");
  } finally {
    project.cleanup();
  }
});

test("一级目录的第二章保留原编号，改计划后预览只含待复核占位", async () => {
  const project = await prepareWritingProject();
  try {
    const chapterId = project.chapters[1];
    const run = await runModelBody(project, chapterId, "第二章专属内容。");
    run.adopt();
    const xml = async () => {
      const preview = await buildSectionWordPreview(project.folder, chapterId);
      if (preview.status !== "ready") throw new Error(preview.status);
      const zip = await JSZip.loadAsync(preview.contents);
      return zip.file("word/document.xml")!.async("string");
    };
    const current = await xml();
    expect(current).toContain("2. ");
    expect(current).toContain("第二章专属内容。");
    expect(current).not.toContain(" TOC ");
    saveFigurePlan(project, chapterId);
    const stale = await xml();
    expect(stale).toContain("【待复核】");
    expect(stale).not.toContain("第二章专属内容。");
  } finally {
    project.cleanup();
  }
});
