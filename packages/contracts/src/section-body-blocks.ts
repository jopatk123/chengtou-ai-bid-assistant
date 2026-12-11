export type SectionBodyBlock =
  | { kind: "paragraph"; text: string }
  | { kind: "list"; start: number | null; items: string[] }
  | { kind: "table"; caption: string; headings: string[]; rows: string[][] };
