import type { SourceBlock } from "@chengtou/contracts";
import type { SourceKind } from "../../modules/ingest/source-format";
import { extractBlocks as extractDocxBlocks } from "./docx-blocks";
import { extractPdfBlocks } from "./pdf-blocks";
import { extractXlsxBlocks } from "./xlsx-blocks";

/**
 * 按格式把原件读成同一套块。三种格式的差异只到这里为止：下游的标段、解析、
 * 目录、写作和导出都只认 `SourceBlock`。
 */
export async function extractSourceBlocks(
  kind: SourceKind,
  buffer: Buffer,
): Promise<SourceBlock[]> {
  if (kind === "pdf") return extractPdfBlocks(buffer);
  if (kind === "xlsx") return extractXlsxBlocks(buffer);
  return extractDocxBlocks(buffer);
}
