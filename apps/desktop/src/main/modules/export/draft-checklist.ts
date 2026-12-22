import {
  pendingMarker,
  type DraftChecklistGroup,
  type DraftExportReview,
} from "@chengtou/contracts";
import {
  sectionPreviewBlocks,
  sectionPreviewParagraphs,
} from "../../infra/content/section-html-blocks";

function ranges(rows: number[]) {
  const parts: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    const start = rows[i];
    while (rows[i + 1] === rows[i] + 1) i++;
    parts.push(start === rows[i] ? String(start) : start + "–" + rows[i]);
  }
  return parts.join("、");
}

/** 只投影当前预检，不保存第二份待办状态，也不把界面用的行号写进导出快照。 */
export function draftChecklist(
  review: DraftExportReview,
): DraftChecklistGroup[] {
  const chapters =
    review.status === "ready"
      ? review.snapshot.chapters
      : review.status === "no_current_body"
        ? review.chapters
        : [];
  const result: DraftChecklistGroup[] = [];
  for (const chapter of chapters) {
    const tasks: string[] = [];
    if (pendingMarker.test(chapter.title))
      result.push({
        step: "outline",
        chapterId: chapter.id,
        title: chapter.title,
        tasks: ["核对目录标题"],
      });
    if (chapter.status === "missing") tasks.push("补充正文");
    if (chapter.status === "stale") tasks.push("复核已采用正文");
    if (chapter.status === "ready") {
      if (chapter.responseProblem) tasks.push(chapter.responseProblem);
      const groups = new Map<string, number[]>();
      function collect(text: string, location: string, row: number) {
        for (const [marker] of text.matchAll(
          new RegExp(pendingMarker.source, "gu"),
        )) {
          const key = location + " · " + marker.slice(1, -1);
          const rows = groups.get(key) ?? [];
          if (rows.at(-1) !== row) rows.push(row);
          groups.set(key, rows);
        }
      }
      let table = 0;
      const blocks = chapter.contentHtml
        ? sectionPreviewBlocks(chapter.contentHtml)
        : chapter.paragraphs.map((text) => ({
            kind: "paragraph" as const,
            text,
          }));
      blocks.forEach((block, index) => {
        if (block.kind !== "table") {
          for (const text of sectionPreviewParagraphs([block]))
            collect(text, "正文", index + 1);
          return;
        }
        const title = "表 " + ++table;
        collect(block.caption, title + " 表题", 0);
        block.headings.forEach((h, i) =>
          collect(h, title + " 第 " + (i + 1) + " 列表头", 0),
        );
        block.rows.forEach((row, n) =>
          row.forEach((cell, i) =>
            collect(cell, title + " / " + block.headings[i], n + 1),
          ),
        );
      });
      for (const [name, rows] of groups) {
        const unit = name.startsWith("正文") ? "块" : "行";
        tasks.push(
          rows[0] === 0 ? name : name + " · 第 " + ranges(rows) + " " + unit,
        );
      }
    }
    if (review.status === "ready")
      for (const w of review.warnings) {
        if (
          w.kind === "unverified_fact" ||
          w.kind === "business" ||
          w.kind === "rule_table" ||
          w.chapterId !== chapter.id
        )
          continue;
        tasks.push(
          w.kind === "figure_placeholder"
            ? w.figurePlaceholders + " 处配图占位"
            : w.figures + " 张配图不可用",
        );
      }
    if (tasks.length)
      result.push({
        title: chapter.title,
        step: "writing",
        editable: chapter.status === "ready",
        chapterId: chapter.id,
        tasks,
      });
  }
  if (review.status === "ready") {
    const { projectName, style } = review.snapshot;
    const settings = [
      ["项目名称", projectName],
      ["模板页眉", style?.config.header.text],
      ["模板页脚", style?.config.footer.text],
    ].flatMap(([label, value]) =>
      value && pendingMarker.test(value) ? [label + "仍含待处理标记"] : [],
    );
    if (settings.length)
      result.push({
        step: "settings",
        title: "项目名称与样式",
        tasks: settings,
      });
    const factTasks = review.warnings.flatMap((w) =>
      w.kind === "unverified_fact"
        ? ["核实「" + w.label + "」 · 引用章节：" + w.chapters.join("、")]
        : [],
    );
    for (const w of review.warnings)
      if (w.kind === "business" && w.target === "facts")
        factTasks.push(w.message);
    if (factTasks.length)
      result.push({ title: "项目事实", step: "facts", tasks: factTasks });
    const ruleTasks = review.warnings.flatMap((w) =>
      w.kind === "rule_table" || (w.kind === "business" && !w.target)
        ? [w.message]
        : [],
    );
    if (ruleTasks.length)
      result.push({
        title: "商务底稿与规则表",
        step: review.snapshot.business ? "business" : "template",
        tasks: ruleTasks,
      });
  }
  return result;
}
