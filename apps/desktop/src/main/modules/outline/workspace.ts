import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  chapterDraftFromChapter,
  type OutlineDraftChapter,
  type OutlineSelectionState,
  type OutlineWorkspace,
  type SuboutlineSnapshot,
} from "@chengtou/contracts";
import { knownSections, latestSuboutlines } from "./section-snapshots";
import { buildNodes } from "./section-nodes";

// Include independent score and section edits, even when the draft version did not change.
export function workspaceKey(db: DatabaseSync) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        db.prepare("SELECT version,analysis_revision FROM outline_draft").get(),
        db
          .prepare(
            "SELECT * FROM outline_score_mapping ORDER BY scope_version,analysis_revision,score_id",
          )
          .all(),
        db.prepare("SELECT max(sequence) FROM suboutline_confirmation").get(),
        db.prepare("SELECT max(sequence) FROM outline_confirmation").get(),
      ]),
    )
    .digest("hex");
}

export function editableChapter(
  chapter: OutlineDraftChapter,
  saved?: SuboutlineSnapshot,
): OutlineDraftChapter {
  if (!saved || chapter.sectionBase === saved.id)
    return chapterDraftFromChapter(chapter);
  return {
    ...chapterDraftFromChapter(chapter),
    sectionBase: saved.id,
    sections: saved.nodes,
  };
}

export function workspace(
  db: DatabaseSync,
  state: OutlineSelectionState,
): OutlineWorkspace {
  const latest = latestSuboutlines(db);
  const backup = db
    .prepare(
      "SELECT saved_at,chapters_json FROM outline_backup WHERE revision=?",
    )
    .get(state.review?.analysisRevision ?? "");
  const chapters =
    state.review?.chapters.map((c) => editableChapter(c, latest.get(c.id))) ??
    [];
  return {
    key: workspaceKey(db),
    version: Number(
      db.prepare("SELECT version FROM outline_draft").get()?.version ?? 0,
    ),
    chapters,
    staleSections: chapters.some((c) => {
      const saved = latest.get(c.id);
      return (
        !!saved?.nodes.length &&
        saved.outlineConfirmationId !== state.confirmation?.id
      );
    }),
    ...(backup
      ? {
          backup: {
            savedAt: String(backup.saved_at),
            titles: (
              JSON.parse(String(backup.chapters_json)) as OutlineDraftChapter[]
            ).map((c) => c.title),
          },
        }
      : {}),
  };
}

// AI proposals lack persistent node IDs. Keep links to existing writing for matching paths.
export function rebaseChapter(
  chapter: OutlineDraftChapter,
  saved?: SuboutlineSnapshot,
): OutlineDraftChapter {
  const sections = chapter.sections?.map((node) => {
    const old = saved?.nodes.find((s) => s.title === node.title);
    return {
      ...node,
      id: node.id ?? old?.id,
      children: node.children.map((leaf) => ({
        ...leaf,
        id: leaf.id ?? old?.children.find((s) => s.title === leaf.title)?.id,
      })),
    };
  });
  return { ...chapter, sectionBase: saved?.id ?? null, sections };
}

export function confirmSections(
  db: DatabaseSync,
  chapters: OutlineDraftChapter[],
  id: string,
  now: string,
) {
  const latest = latestSuboutlines(db);
  const insert = db.prepare(
    "INSERT INTO suboutline_confirmation(id,root_id,outline_confirmation_id,parent_id,nodes_json,saved_at) VALUES(?,?,?,?,?,?)",
  );
  for (const chapter of chapters) {
    const saved = latest.get(chapter.id);
    const current = editableChapter(chapter, saved);
    const nodes = buildNodes(
      current.sections ?? [],
      knownSections(db, saved, current.sections) ?? null,
    );
    if (!nodes.length && !saved?.nodes.length) continue;
    insert.run(
      crypto.randomUUID(),
      chapter.id,
      id,
      saved?.id ?? null,
      JSON.stringify(nodes),
      now,
    );
  }
}
