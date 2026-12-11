import { createHash } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  OutlineSelectionState,
  WritingOutlineNode,
} from "@chengtou/contracts";
import { readOutlineSelectionFromDatabase } from "../../outline-confirmation";
import { latestSuboutlines } from "./suboutline";

function nodeKey(path: { id: string; title: string }[]): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        "suboutline-node:v1",
        path.map(({ id, title }) => [id, title]),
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
        nodeKey: nodeKey([root, section]),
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
          nodeKey: nodeKey([root, section, child]),
        });
      });
    });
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
