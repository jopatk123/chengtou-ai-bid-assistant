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

// 格式目录、签署定义和填写说明只解释要求，没有可直接插图或签字的位置。
function isInstruction(text: string) {
  const line = text.replace(/\s/g, "");
  return (
    /^(?:[①-⑳]|[一二三四五六七八九十]+[、-]).*证明材料(?:（[^）]*）)?$/.test(
      line,
    ) ||
    /^(?:说明[：:]|\d+(?:\.\d+)*涉及[“「].*签字|[（(]\d+[）)].*指由)/.test(
      line,
    ) ||
    /请投标人按照实际情况编制填写|应符合下列规定|视同满足本项资格条件|应按照本章载明的格式|投标截止时间前（不含投标截止时间的当月）/.test(
      line,
    )
  );
}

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
        isInstruction(context) ||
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
      !isInstruction(p.context) &&
      !excluded.has(p.chapterId) &&
      !summary.fields.some(
        (f) =>
          f.chapterId === p.chapterId &&
          (f.context === p.context || f.context?.startsWith(p.context + " · ")),
      ),
  );
}
