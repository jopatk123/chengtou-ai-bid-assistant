import type { FigureFit, FigureGeneration, FigureSize } from "./section-figure";

export type SectionBodyBlock =
  | { kind: "paragraph"; text: string }
  | { kind: "list"; start: number | null; items: string[] }
  | { kind: "table"; caption: string; headings: string[]; rows: string[][] }
  | {
      kind: "figure";
      generation: FigureGeneration;
      size: FigureSize;
      fit: FigureFit;
      /** 图片说明；图片无法显示时的替代文字。 */
      alt: string;
      caption: string;
      /** 生成提示词；Mermaid 源码、HTML 片段等也写在这里。 */
      prompt: string;
      /** 程序绑定的资源编号；尚未绑定时为空。 */
      assetId: string | null;
    };
