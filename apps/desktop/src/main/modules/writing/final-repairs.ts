import { scoreEvidence, linkProofs } from "./score-evidence";
import { expandProposal, confirmationChanges } from "./scheme-review";
import {
  fillProposal,
  labelledChanges,
  vehicleChanges,
} from "./repair-proposals";
import { readFactSheetFromDatabase } from "../facts/fact-sheet";
import type { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import type {
  FinalChange,
  FinalPlan,
  ReviewCriterion,
} from "@chengtou/contracts";
import { readOutlineSelectionFromDatabase } from "../outline/outline-confirmation";
import { readServicePeriodFromDatabase } from "../facts/project-facts";
import {
  readSectionDraftFromDatabase,
  saveSectionEditInTransaction,
} from "./section-draft";
import { withProject } from "../../infra/db/project-transaction";
import { readWritingOutlineFromDatabase } from "../outline/writing-outline";
import { readSectionWritingContextFromDatabase } from "./section-context";
import { readQuotableFacts } from "../facts/quotable-facts";
import {
  readDependencies,
  replaceDependencies,
} from "../dependencies/dependency";

export type ReviewBody = {
  chapterId: string;
  title: string;
  bodyId: string;
  adoptionId: string;
  markdown: boolean;
  lines: string[];
  scores: string[];
};
export function finalBasis(db: DatabaseSync) {
  const outline = readOutlineSelectionFromDatabase(db);
  const tree = readWritingOutlineFromDatabase(db, outline),
    period = readServicePeriodFromDatabase(db);
  const groups = new Map<string, ReviewCriterion>();
  const bodies: ReviewBody[] = [];
  for (const node of tree.filter((n) => n.isLeaf)) {
    const ctx = readSectionWritingContextFromDatabase(
      db,
      node.id,
      outline,
      tree,
    );
    if (ctx.status !== "ready") continue;
    const draft = readSectionDraftFromDatabase(
      db,
      node.id,
      outline,
      period,
      tree,
    );
    for (const { id, name, points, criterion } of ctx.scores) {
      if (!groups.has(id))
        groups.set(id, {
          id,
          name,
          points,
          criterion,
          titles: [],
          evidence: [],
          inputKey: "",
        });
      if (draft.adopted && !draft.adoptedNeedsReview)
        groups.get(id)!.titles.push(node.title);
    }
    if (!draft.adopted || draft.adoptedNeedsReview) continue;
    const { body } = draft.adopted;
    bodies.push({
      chapterId: node.id,
      title: node.title,
      adoptionId: draft.adopted.id,
      bodyId: body.id,
      markdown: body.markdown !== undefined,
      lines: body.markdown?.split("\n") ?? body.paragraphs,
      scores: ctx.scores.map((s) => s.id),
    });
  }
  const sheet = readFactSheetFromDatabase(db);
  const facts =
    sheet.version === sheet.confirmedVersion && !sheet.needsReview
      ? readQuotableFacts(db, true)
      : [];
  const vehicles = facts.filter(
    (f) =>
      f.groupTitle === "保障车辆" &&
      /^.+ · \S+$/u.test(f.label) &&
      f.value.includes(f.label.split(" · ")[1]),
  );
  const criteria = [...groups.values()];
  const attachments = scoreEvidence(db);
  for (const item of criteria) {
    const sections = bodies.filter((b) => b.scores.includes(item.id));
    const evidence = linkProofs(
      item,
      sections.flatMap((b) => b.lines).join("\n"),
      attachments,
    );
    item.evidence = evidence.map(
      (e) =>
        e.name +
        " · " +
        e.label +
        (e.hash ? "（已匹配，原件待核）" : "（图片缺失）"),
    );
    item.inputKey = createHash("sha256")
      .update(JSON.stringify([item, sections, evidence]))
      .digest("hex");
  }
  const confirmations = bodies.flatMap(confirmationChanges);
  const changes = bodies.flatMap((b) => [
    ...vehicleChanges(b, vehicles),
    ...labelledChanges(b, facts),
  ]);
  const key = createHash("sha256")
    .update(JSON.stringify([criteria, bodies, facts]))
    .digest("hex");
  const plan: FinalPlan = { key, criteria, changes, confirmations };
  return { plan, bodies, facts };
}
export const finalPlan = (folder: string) =>
  withProject(folder, (db) => finalBasis(db).plan);
export function applyFinalChanges(
  folder: string,
  key: string,
  changes: FinalChange[],
) {
  return withProject(folder, (db) => {
    const { plan, bodies, facts } = finalBasis(db);
    if (plan.key !== key) throw Error("正文或评分依据已更新，请重新终审。");
    if (!changes.length) throw Error("请选择修复内容。");
    const used = new Set<string>();
    for (const c of changes) {
      const b = bodies.find((b) => b.chapterId === c.chapterId);
      const pos = JSON.stringify([c.chapterId, c.line]);
      if (
        !b ||
        !Number.isInteger(c.line) ||
        used.has(pos) ||
        !c.after.trim() ||
        b.lines[c.line] !== c.before ||
        /[\r\n]/u.test(c.after) ||
        c.before.trim().startsWith("|")
      )
        throw Error("修复位置冲突，请重新检查。");
      if (c.origin === "fact" || c.origin === "confirm") {
        if (
          !(c.origin === "confirm" ? plan.confirmations : plan.changes).some(
            (x) =>
              x.chapterId === c.chapterId &&
              x.line === c.line &&
              x.after === c.after,
          )
        )
          throw Error("事实已变化。");
      } else if (c.origin === "expand") {
        const extra = c.after
          .slice(c.before.length)
          .split("【待复核：确认评分补强】")[0];
        if (expandProposal(b, c.line, extra)?.after !== c.after)
          throw Error("补强内容不符合原文或复核要求。");
      } else {
        const [start] = c.before.split("【待填写】");
        const fill = c.after
          .slice(start.length)
          .split("【待复核：确认补写方案】")[0];
        if (
          c.origin !== "ai" ||
          fillProposal(b, c.line, fill)?.after !== c.after
        )
          throw Error("补写内容不符合原文或复核要求。");
      }
      used.add(pos);
      b.lines[c.line] = c.after;
    }
    const updated = bodies.filter((b) =>
      changes.some((c) => c.chapterId === b.chapterId),
    );
    for (const b of updated) {
      saveSectionEditInTransaction(db, folder, b.chapterId, {
        expectedBodyId: b.bodyId,
        ...(b.markdown
          ? { markdown: b.lines.join("\n") }
          : { paragraphs: b.lines }),
      });
      if (
        changes.some((c) => c.chapterId === b.chapterId && c.origin === "fact")
      ) {
        const owner = { type: "section_adoption" as const, id: b.adoptionId };
        const refs = readDependencies(db, owner);
        replaceDependencies(db, owner, [
          ...refs,
          ...facts
            .filter((f) =>
              changes.some(
                (c) =>
                  c.chapterId === b.chapterId &&
                  c.origin === "fact" &&
                  c.after.includes(f.value),
              ),
            )
            .filter(
              (f) => !refs.some((r) => r.type === "fact" && r.id === f.id),
            )
            .map((f) => ({
              type: "fact" as const,
              id: f.id,
              version: f.version,
            })),
        ]);
      }
    }
    return updated.length;
  });
}
