import { extname } from "node:path";
import { SOURCE_KINDS, type SourceKind } from "@chengtou/contracts";

/**
 * 可导入的源文件格式。
 *
 * 招标文件常见三种载体：Word（可带表格与样式）、PDF（扫描件除外）、Excel（评分表、
 * 清单、报价表）。三者都转成同一套 `SourceBlock`，下游的标段、解析、目录和写作
 * 不区分来源格式。格式清单以契约为准，这里只补主进程侧的判定与提示。
 */
export { SOURCE_KINDS, type SourceKind };

/** 单份原件的上限。超过时拒绝导入，而不是在转换阶段耗尽内存。 */
export const MAX_SOURCE_BYTES = 256 * 1024 * 1024;

/** 导入中途的暂存文件名；项目副本和清理逻辑都要跳过它。 */
export const SOURCE_STAGING_NAME = ".importing-source";

/** 原件在 `sources/originals/` 下的命名：`<uuid>.<格式>`，都为只读保存。 */
export const OWNED_SOURCE_NAME = new RegExp(
  `^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\\.(?:${SOURCE_KINDS.join("|")})$`,
);

export function sourceKindOf(file: string): SourceKind | undefined {
  const extension = extname(file).toLowerCase().slice(1);
  return SOURCE_KINDS.find((kind) => kind === extension);
}

/** 界面上展示的格式名。 */
export const SOURCE_KIND_LABEL: Record<SourceKind, string> = {
  docx: "DOCX",
  pdf: "PDF",
  xlsx: "XLSX",
};

/** 允许用户在对话框里选到的扩展名，与 `SOURCE_KINDS` 保持一致。 */
export const SOURCE_EXTENSIONS: string[] = [...SOURCE_KINDS];

export const SOURCE_ERROR = {
  unsupported: "只支持 DOCX、PDF 和 XLSX 文件。Excel 请另存为 .xlsx 后再导入。",
  tooLarge: "文件超过 256 MB。请拆分后分次导入，或只导入与本次投标相关的部分。",
  missing: "找不到源文件，可能已被移动或删除。请重新选择文件。",
  busy: "文件正被其他程序占用。请关闭打开它的 Word、WPS 或阅读器后重试。",
  unreadable:
    "没有权限读取该文件。请检查文件权限，或把它复制到本机磁盘后重试。",
  docxEmpty:
    "无法读取正文。请确认原件含文字且可用 Word 或 WPS 打开；加密文档请解密后重新导入。",
  pdfEncrypted: "PDF 已加密。请先用阅读器解密或另存为未加密的 PDF 再导入。",
  pdfDamaged: "PDF 已损坏或不是有效的 PDF 文件。请换一份完整的文件。",
  pdfScanned:
    "这份 PDF 没有文字层，可能是扫描件。请提供可复制文字的版本，或先用 OCR 转换后再导入。",
  pdfEmpty: "PDF 里没有可读取的页面内容。",
  xlsxUnreadable:
    "无法读取表格。请确认文件未加密、可用 Excel 或 WPS 打开，并且是 .xlsx 格式。",
  xlsxTooLarge: "工作表超过 5000 行或 100 列。请拆分工作表后重新导入。",
  xlsxEmpty: "表格里没有可读取的内容。请确认工作表不是空白或只有格式。",
} as const;

/** 解析器没抛错但读不出任何块时的提示。 */
export function emptySourceMessage(kind: SourceKind): string {
  if (kind === "pdf") return SOURCE_ERROR.pdfScanned;
  if (kind === "xlsx") return SOURCE_ERROR.xlsxEmpty;
  return SOURCE_ERROR.docxEmpty;
}

/** 按错误名把解析库的异常翻成用户能处理的提示。 */
export function conversionErrorMessage(
  kind: SourceKind,
  error: unknown,
): string {
  const name = (error as { name?: string })?.name ?? "";
  if (kind === "pdf") {
    if (name === "PasswordException") return SOURCE_ERROR.pdfEncrypted;
    if (name === "InvalidPDFException") return SOURCE_ERROR.pdfDamaged;
    if (name === "NoTextError") return SOURCE_ERROR.pdfScanned;
    if (name === "EmptyPdfError") return SOURCE_ERROR.pdfEmpty;
    return SOURCE_ERROR.pdfDamaged;
  }
  if (kind === "xlsx") {
    if (name === "XlsxTooLargeError") return SOURCE_ERROR.xlsxTooLarge;
    if (name === "EmptyWorkbookError") return SOURCE_ERROR.xlsxEmpty;
    return SOURCE_ERROR.xlsxUnreadable;
  }
  return SOURCE_ERROR.docxEmpty;
}

/** 复制原件阶段的错误：占用、权限、丢失要和格式错误分开说。 */
export function copyErrorMessage(error: unknown): string {
  const code = (error as { code?: string })?.code ?? "";
  if (code === "EBUSY" || code === "ETXTBSY") return SOURCE_ERROR.busy;
  if (code === "EACCES" || code === "EPERM") return SOURCE_ERROR.unreadable;
  if (code === "ENOENT") return SOURCE_ERROR.missing;
  if (code === "ENOSPC") return "磁盘空间不足，无法保存原件。";
  return "复制原件失败，请检查文件和项目目录后重试。";
}

/** 转换器用的显式错误类型：让上层按名字映射提示，而不是靠字符串内容匹配。 */
export class SourceReadError extends Error {
  constructor(readonly sourceName: string) {
    super(sourceName);
    this.name = sourceName;
  }
}
