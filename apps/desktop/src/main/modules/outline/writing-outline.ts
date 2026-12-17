import { createHash } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  OutlineSelectionState,
  WritingOutlineNode,
  SectionGuidance,
} from "@chengtou/contracts";
import { readOutlineSelectionFromDatabase } from "../../outline-confirmation";
import { latestSuboutlines } from "./suboutline";

function nodeKey(
  path: { id: string; title: string }[],
  guidance: SectionGuidance,
): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        "suboutline-node:v1",
        path.map(({ id, title }) => [id, title]),
        ...(guidance.focus || guidance.scoreIds
          ? [guidance.focus, guidance.scoreIds]
          : []),
      ]),
    )
    .digest("hex");
}

export function readWritingOutlineFromDatabase(
  db: DatabaseSync,
  outline: OutlineSelectionState = readOutlineSelectionFromDatabase(db),
): WritingOutlineNode[] {
  const confirmation = outline.confirmation;
  if (!confirmation) return [];
  const suboutlines = latestSuboutlines(db);
  return confirmation.snapshot.chapters.flatMap((root, rootIndex) => {
    const saved = suboutlines.get(root.id);
    const hasChildren = !!saved?.nodes.length;
    const needsReview =
      outline.needsReview ||
      (hasChildren && saved.outlineConfirmationId !== confirmation.id);
    const leaves =
      saved?.nodes.flatMap((n) => (n.children.length ? n.children : [n])) ?? [];

    const mapped = confirmation.snapshot.coverage.flatMap(
      ({ scoreId, decision }) =>
        decision?.kind === "chapter" && decision.chapterId === root.id
          ? [scoreId]
          : [],
    );
    const assigned = new Set(
      leaves.flatMap((n) => (n.scoreIds?.length ? n.scoreIds : mapped)),
    );
    // 新映射或移除小节后，未细分的评分仍由全章共同响应。
    function guidance(node: SectionGuidance): SectionGuidance {
      const scoreIds = mapped.filter(
        (id) => node.scoreIds?.includes(id) || !assigned.has(id),
      );
      return {
        ...(node.focus ? { focus: node.focus } : {}),
        ...(node.scoreIds && scoreIds.length ? { scoreIds } : {}),
      };
    }
    const rootNumber = String(rootIndex + 1);
    const nodes: WritingOutlineNode[] = [
      {
        id: root.id,
        title: root.title,
        rootId: root.id,
        number: rootNumber,
        depth: 1,
        isLeaf: !hasChildren,
        needsReview,
      },
    ];
    saved?.nodes.forEach((section, sectionIndex) => {
      const number = rootNumber + "." + (sectionIndex + 1);
      nodes.push({
        id: section.id,
        title: section.title,
        rootId: root.id,
        number,
        depth: 2,
        isLeaf: !section.children.length,
        needsReview,
        ...(!section.children.length ? guidance(section) : {}),
        nodeKey: nodeKey([root, section], guidance(section)),
      });
      section.children.forEach((child, index) => {
        nodes.push({
          id: child.id,
          title: child.title,
          rootId: root.id,
          number: number + "." + (index + 1),
          depth: 3,
          isLeaf: true,
          needsReview,
          ...guidance(child),
          nodeKey: nodeKey([root, section, child], guidance(child)),
        });
      });
    });
    if (root.targetWords && root.contentMode === "ai") {
      const writing = nodes.filter((n) => n.isLeaf);
      const each = Math.floor(root.targetWords / writing.length);
      writing.forEach((n, i) => {
        n.targetWords = Math.min(
          10000,
          Math.max(
            100,
            each + (i < root.targetWords! % writing.length ? 1 : 0),
          ),
        );
      });
    }
    return nodes;
  });
}

export function readWritingOutline(folder: string): WritingOutlineNode[] {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readWritingOutlineFromDatabase(db);
  } finally {
    db.close();
  }
}
