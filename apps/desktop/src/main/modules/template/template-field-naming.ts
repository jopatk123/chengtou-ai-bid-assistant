import type { TemplateFieldKind, TemplateFillBy } from "@chengtou/contracts";

/** 报价限定（大小写、单位、采购包）决定取值，整段保留。 */
const PRICE = /投标总价|投标报价|投标总金额/;
/** 去掉非金额单位的括号；「元 / 万元 / 亿元」原样留下，不改写成万元。 */
const OTHER_PARENS = /[（(](?![万亿]?元)[^)）]*[)）]/g;
const SIGNATURE = /盖章|签字|签名|公章|手印|法人章|签章/;
const ATTACHMENT_FILE = /复印件|扫描件|证明材料|证件图片/;
const ATTACHMENT_DOC = /附件|营业执照|资质证书/;
const TEXT_ATTRIBUTE = /(?:证书)?编号|证号|发证机关|发证机构|有效期(?:至|止)?/;

export function compactLabel(label: string): string {
  return label.replace(/[\s\u3000]/g, "").replace(/[:：]+$/, "");
}

/** 字段名去掉填写提示括号，保留主体词和金额单位。 */
export function fieldNameOf(label: string): string {
  const compact = compactLabel(label);
  if (!compact) return "";
  if (PRICE.test(compact)) return compact;
  return compact.replace(OTHER_PARENS, "");
}

export function isSignatureField(label: string): boolean {
  return SIGNATURE.test(label);
}

/**
 * 复印件、扫描件、证明材料等是附件槽；
 * 资质证书编号 / 发证机关 / 有效期仍是文字属性。
 * 签章位优先，避免把盖章处当成可嵌入图片。
 */
export function isAttachmentField(label: string): boolean {
  if (isSignatureField(label)) return false;
  const compact = compactLabel(label);
  if (ATTACHMENT_FILE.test(compact)) return true;
  return ATTACHMENT_DOC.test(compact) && !TEXT_ATTRIBUTE.test(compact);
}

export function fieldRole(label: string): {
  name: string;
  kind: TemplateFieldKind;
  fillBy: TemplateFillBy;
  signature: boolean;
} {
  const signature = isSignatureField(label);
  return {
    name: fieldNameOf(label),
    signature,
    fillBy: signature ? "manual" : "ai",
    kind: signature || !isAttachmentField(label) ? "text" : "attachment",
  };
}
