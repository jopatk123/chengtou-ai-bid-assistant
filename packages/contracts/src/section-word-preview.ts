/** 单节 Word 预览的结果：预览是本机生成的 DOCX，交给系统默认程序打开。 */
export type SectionWordPreviewResult =
  | { status: "opened" }
  | { status: "open_failed"; path: string }
  | {
      status:
        "no_body" | "evidence_required" | "chapter_excluded" | "style_required";
    };
