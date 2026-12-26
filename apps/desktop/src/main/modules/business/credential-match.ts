import type {
  LibraryCertificate,
  LibraryPerformance,
} from "@chengtou/contracts";

/** 明确命中资信条目后的结果；无关字段为 `null`。 */
export type CredentialMatch =
  | { kind: "matched"; value: string | null; imageIds: string[] }
  | { kind: "blocked"; reason: string };

type CertificateAttribute = "number" | "issuer" | "validUntil" | "attachment";

type PerformanceAttribute =
  | "projectName"
  | "clientName"
  | "completedAt"
  | "amount"
  | "attachment"
  | "amountUnit";

type CertificateHit = {
  certificate: LibraryCertificate;
  attribute: CertificateAttribute;
  nameKey: string;
};

type PerformanceHit = {
  performance: LibraryPerformance;
  attribute: PerformanceAttribute;
};

const MARK = "业绩";

/**
 * 按模板字段的明确名称匹配资信库证书或业绩。
 * 名称加后缀精确组合，支持常见标点；不靠含糊子串，也不占用「项目名称」「投标报价」这类通用字段。
 * 证书日期为 `YYYY-MM-DD`，业绩完工为 `YYYY-MM`；`today` 为本地 `YYYY-MM-DD`，按日历日比较。
 */
export function matchCredential(
  fieldName: string,
  certificates: readonly LibraryCertificate[],
  performances: readonly LibraryPerformance[],
  today: string,
): CredentialMatch | null {
  const fieldKey = flatten(fieldName);
  if (!fieldKey) return null;
  const performance = fieldKey.includes(MARK)
    ? matchPerformance(fieldKey, performances)
    : null;
  if (performance) return performance;
  return matchCertificate(fieldKey, certificates, today);
}

function matchCertificate(
  fieldKey: string,
  certificates: readonly LibraryCertificate[],
  today: string,
): CredentialMatch | null {
  const hits: CertificateHit[] = [];
  for (const certificate of certificates) {
    const nameKey = flatten(certificate.name);
    if (!nameKey || !fieldKey.startsWith(nameKey)) continue;
    const attribute = certificateAttribute(fieldKey.slice(nameKey.length));
    if (attribute) hits.push({ certificate, attribute, nameKey });
  }
  if (!hits.length) return null;
  const longest = Math.max(...hits.map((hit) => hit.nameKey.length));
  const chosen = hits.filter((hit) => hit.nameKey.length === longest);
  if (chosen.length > 1)
    return blocked("资信库存在同名证书，无法确定填写哪一份");
  const { certificate, attribute } = chosen[0];
  const validity = certificateValidity(certificate, today);
  if (validity) return blocked(validity);
  const images = [...certificate.imageAssetIds];
  if (attribute === "attachment") {
    return images.length
      ? { kind: "matched", value: null, imageIds: images }
      : blocked("证书未关联复印件图片");
  }
  const value =
    attribute === "number"
      ? text(certificate.number)
      : attribute === "issuer"
        ? text(certificate.issuer)
        : text(certificate.validUntil);
  if (!value)
    return blocked(
      attribute === "number"
        ? "证书未填写编号"
        : attribute === "issuer"
          ? "证书未填写发证机关"
          : "证书未填写有效期",
    );
  return { kind: "matched", value, imageIds: images };
}

function matchPerformance(
  fieldKey: string,
  performances: readonly LibraryPerformance[],
): CredentialMatch | null {
  const index = fieldKey.lastIndexOf(MARK);
  const nameKey = fieldKey.slice(0, index);
  const attribute = performanceAttribute(fieldKey.slice(index + MARK.length));
  if (!nameKey || !attribute) return null;
  const hits: PerformanceHit[] = [];
  for (const performance of performances) {
    if (flatten(performance.projectName) === nameKey)
      hits.push({ performance, attribute });
  }
  if (!hits.length) return null;
  if (hits.length > 1) return blocked("资信库存在同名业绩，无法确定填写哪一份");
  const { performance } = hits[0];
  if (attribute === "amountUnit")
    return blocked("合同金额单位不是万元，不能从资信库直接填写");
  const images = [...performance.proofAssetIds];
  if (attribute === "attachment") {
    return images.length
      ? { kind: "matched", value: null, imageIds: images }
      : blocked("业绩未关联证明材料");
  }
  const value =
    attribute === "projectName"
      ? text(performance.projectName)
      : attribute === "clientName"
        ? text(performance.clientName)
        : attribute === "completedAt"
          ? text(performance.completedAt)
          : amountText(performance.amountWan);
  if (!value)
    return blocked(
      attribute === "projectName"
        ? "业绩未填写项目名称"
        : attribute === "clientName"
          ? "业绩未填写委托单位"
          : attribute === "completedAt"
            ? "业绩未填写完工年月"
            : "业绩未填写合同金额",
    );
  return { kind: "matched", value, imageIds: images };
}

function certificateAttribute(rest: string): CertificateAttribute | null {
  if (!rest || rest === "编号" || rest === "证书编号" || rest === "证号")
    return "number";
  if (rest === "发证机关" || rest === "发证机构") return "issuer";
  if (rest === "有效期至" || rest === "有效期止") return "validUntil";
  if (rest === "复印件" || rest === "扫描件" || rest === "附件")
    return "attachment";
  return null;
}

function performanceAttribute(rest: string): PerformanceAttribute | null {
  if (rest === "项目名称") return "projectName";
  if (rest === "委托单位") return "clientName";
  if (rest === "完工年月") return "completedAt";
  if (rest === "合同金额万元") return "amount";
  if (rest.startsWith("合同金额")) return "amountUnit";
  if (
    rest === "证明材料" ||
    rest === "复印件" ||
    rest === "扫描件" ||
    rest === "附件"
  )
    return "attachment";
  return null;
}

function certificateValidity(
  certificate: LibraryCertificate,
  today: string,
): string | null {
  const from = text(certificate.validFrom);
  const until = text(certificate.validUntil);
  if (from && from > today) return "证书尚未生效，不能用于回填";
  if (until && until < today) return "证书已过期，不能用于回填";
  return null;
}

/** 去掉空白、常见标点和演示用虚构标注，全半角统一后再比；后缀本身要保留。 */
function flatten(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/（虚构[^）]*）/gu, "")
    .replace(/\(虚构[^)]*\)/gu, "")
    .replace(
      /[\s\u3000:：()（）【】[\]{}｛｝「」『』《》〈〉·•._、,，;；/／\-–—]/g,
      "",
    )
    .toLowerCase();
}

function text(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const found = value.trim();
  return found || null;
}

function amountText(value: number | null): string | null {
  if (value === null || !Number.isFinite(value)) return null;
  return String(value);
}

function blocked(reason: string): CredentialMatch {
  return { kind: "blocked", reason };
}
