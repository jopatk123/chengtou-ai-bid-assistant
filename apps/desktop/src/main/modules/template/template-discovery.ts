import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
  SourceBlock,
  TemplateChapter,
  TemplateSummary,
  TemplateClassifyMaterial,
} from "@chengtou/contracts";
import { paragraphSlots } from "./paragraph-slots";

type Probe = TemplateClassifyMaterial["fields"][number];
const path = (folder: string, version: number) =>
  join(folder, "template", "v" + version, "discovery.json");

/** 从本地扫描未覆盖的段落挑出可能的附件和签署要求。原句在章内必须能唯一定位。 */
export function discoveryProbes(
  blocks: SourceBlock[],
  chapters: Pick<TemplateChapter, "id" | "startBlock" | "endBlock">[],
) {
  const probes: Probe[] = [];
  for (const chapter of chapters) {
    const texts = blocks
      .slice(chapter.startBlock, chapter.endBlock)
      .filter((b) => b.kind === "paragraph")
      .map((b) => b.text.trim());
    for (const context of texts) {
      if (
        context.length > 140 ||
        !/(复印件|扫描件|附后|证明材料|另附|签字|签章|盖章)/.test(context) ||
        paragraphSlots(context).length ||
        texts.indexOf(context) !== texts.lastIndexOf(context)
      )
        continue;
      probes.push({
        id: "probe:" + probes.length,
        chapterId: chapter.id,
        name: "待判断·材料要求",
        context,
      });
    }
  }
  return probes;
}
export function saveProbes(folder: string, version: number, probes: Probe[]) {
  writeFileSync(path(folder, version), JSON.stringify(probes));
}
export function readProbes(folder: string, summary: TemplateSummary) {
  const file = path(folder, summary.version);
  if (!existsSync(file)) return [];
  const probes = JSON.parse(readFileSync(file, "utf8")) as Probe[];
  const active = new Set(
    summary.fields.filter((f) => f.status !== "na").map((f) => f.chapterId),
  );
  const excluded = new Set(
    summary.fields
      .filter((f) => !active.has(f.chapterId))
      .map((f) => f.chapterId),
  );
  return probes.filter(
    (p) =>
      !excluded.has(p.chapterId) &&
      !summary.fields.some(
        (f) =>
          f.chapterId === p.chapterId &&
          (f.context === p.context || f.context?.startsWith(p.context + " · ")),
      ),
  );
}
