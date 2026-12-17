export interface SectionGuidance {
  focus?: string;
  scoreIds?: string[];
}
export interface SuboutlineLeaf extends SectionGuidance {
  id: string;
  title: string;
}

export interface SuboutlineNode extends SuboutlineLeaf {
  children: SuboutlineLeaf[];
}

export interface SuboutlineSnapshot {
  id: string;
  rootId: string;
  outlineConfirmationId: string;
  nodes: SuboutlineNode[];
  savedAt: string;
}

export interface SuboutlineEditLeaf extends SectionGuidance {
  id?: string;
  title: string;
}

export interface SuboutlineEditNode extends SuboutlineEditLeaf {
  children: SuboutlineEditLeaf[];
}

export interface ConfirmSuboutlineRequest {
  outlineConfirmationId: string;
  expectedSnapshotId: string | null;
  nodes: SuboutlineEditNode[];
}

export type SuboutlineState = {
  status: "ready" | "outline_required" | "outline_stale" | "root_excluded";
  outlineConfirmationId: string | null;
  saved: SuboutlineSnapshot | null;
  needsReview: boolean;
  scoreTitles: string[];
};

export type ConfirmSuboutlineResult =
  | { status: "saved"; state: SuboutlineState }
  | { status: "changed" | "invalid"; message: string };

export interface WritingOutlineNode extends SectionGuidance {
  targetWords?: number;
  id: string;
  title: string;
  rootId: string;
  number: string;
  depth: 1 | 2 | 3;
  isLeaf: boolean;
  needsReview: boolean;
  /** Changes when this node or its ancestry changes; sibling order is excluded. */
  nodeKey?: string;
}
