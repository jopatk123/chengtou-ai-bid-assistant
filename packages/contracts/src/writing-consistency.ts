/** 一致性台账与跨节核对（FR-WRT-08）。判定口径见 `docs/02-架构与技术路线.md` §7.3.6。 */

export type ConsistencyOrigin = "analysis" | "fact" | "section";

export interface ConsistencyLedgerEntry {
  /** 主体名称，与正文中的标签一致。 */
  subject: string;
  /** 台账中的已确认口径。 */
  expected: string;
  /** 口径来源：已确认解析或已确认事实。 */
  origin: "analysis" | "fact";
}

export interface ConsistencyIssue {
  id: string;
  subject: string;
  /** 台账口径；台账缺该主体时为另一小节的表述。 */
  expected: string;
  expectedOrigin: ConsistencyOrigin;
  /** 口径来自另一小节时的章节 ID。 */
  expectedChapterId?: string;
  /** 正文中的表述。 */
  found: string;
  chapterId: string;
  number: string;
  title: string;
  /** 正文原句摘录，用于定位。 */
  excerpt: string;
}

export interface WritingConsistencyState {
  /** 台账：已确认的人员、数字、名称和承诺口径；尚未确认目录时为空。 */
  ledger: ConsistencyLedgerEntry[];
  /** 逐条冲突，按写作树顺序。 */
  issues: ConsistencyIssue[];
  /** 参与核对的小节数：已采用且未待复核的正文。 */
  checkedSections: number;
  /** 写作树中的叶子小节数。 */
  totalSections: number;
}
