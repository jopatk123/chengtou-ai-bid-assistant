import type { DatabaseSync } from "node:sqlite";
import type { ReviewCriterion } from "@chengtou/contracts";
import { businessExportFields } from "../business/business-proofs";
import { businessImageManifest } from "../business/full-book-images";
import { parseImageIds } from "../business/business-fill-docx";
import { staleOwners } from "../dependencies/dependency";

export function scoreEvidence(db: DatabaseSync) {
  const template = db
    .prepare("SELECT id,status FROM template ORDER BY version DESC LIMIT 1")
    .get();
  if (
    template?.status !== "confirmed" ||
    db.prepare("SELECT mode FROM project LIMIT 1").get()?.mode !== "full"
  )
    return [];
  const stale = new Set(staleOwners(db, "template_field"));
  const fields = businessExportFields(db, String(template.id), stale).filter(
    (f) =>
      !stale.has(String(f.id)) &&
      f.status === "filled" &&
      (f.person_proofs || f.proof_labels),
  );
  const manifest = new Map(
    businessImageManifest(fields)?.map((x) => [x.id, x.sha256]),
  );
  return fields.flatMap((f) => {
    const labels: string[] = JSON.parse(
      String(f.person_proofs || f.proof_labels),
    );
    return parseImageIds(f).flatMap((id, i) => {
      const label = labels[i];
      if (!label || /身份证|授权书|银行|电话/u.test(label)) return [];
      const hash = manifest.get(id);
      return [{ name: String(f.name), label, hash }];
    });
  });
}
export function linkProofs(
  item: Pick<ReviewCriterion, "name" | "criterion">,
  text: string,
  assets: ReturnType<typeof scoreEvidence>,
) {
  return assets.filter(({ name, label }) => {
    const person = /^(.+?)（(项目经理|技术负责人|施工人员|售后人员)）$/u.exec(
      name,
    );
    if (person)
      return (
        text.includes(person[1]) &&
        (person[2] === "施工人员"
          ? /施工.*人员/u.test(item.name)
          : item.name.includes(person[2])) &&
        /证书|操作证|社保|劳动合同/u.test(label)
      );
    if (name === "保障车辆证明")
      return (
        /车辆/u.test(item.name) &&
        text.includes(label.slice(label.indexOf("-") + 1))
      );
    if (name === "产品资质及检测报告")
      return /技术方案|响应情况|专利|检测报告|软件著作权/u.test(item.name);
    if (name.startsWith("同类业绩")) return /业绩/u.test(item.name);
    return false;
  });
}
