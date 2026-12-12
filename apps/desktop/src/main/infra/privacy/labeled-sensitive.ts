const id =
  /(?:身份证(?:号(?:码)?|件编号)?|证件(?:号(?:码)?|编号)|护照(?:号(?:码)?|编号))(?:\s*[:=]\s*|\s+|[ \t]*\|[ \t]*)(?=[A-Z0-9]{0,23}\d)[A-Z0-9]{6,24}(?![A-Z0-9])/iu;
const phone =
  /(?:联系方式|联系电话|联系人电话|联络电话|电话号码|电话|手机号(?:码)?|手机|传真)(?:\s*[:=]\s*|\s+|[ \t]*\|[ \t]*)(\+?[\d() \t-]{7,32})(?![\d()-])/gu;
const email =
  /(?:电子邮箱|电子邮件|邮箱|电子信箱)(?:\s*[:=]\s*|\s+|[ \t]*\|[ \t]*)[\p{L}\p{N}.!#$%&'*+/=?^_{}|~-]{1,64}@[\p{L}\p{N}.-]{1,128}\.[\p{L}]{2,24}/u;
const account =
  /(?:银行账[号户]|开户账号|收款账[号户]|银行卡号|对公账号|账户号码)(?:\s*[:=]\s*|\s+|[ \t]*\|[ \t]*)\d(?:[ -]?\d){7,31}(?![ -]?\d)/u;
const finances =
  /(?:资产总额|负债总额|资产负债率|营业收入|净利润)(?:\s*[:=]\s*|\s+|[ \t]*\|[ \t]*)[¥$]?[ \t]*[+-]?\d/u;

/**
 * 标注了名称的证件号、联系方式和财务值；只作纵深防御，不是通用脱敏。
 * 检查用的副本做 NFKC 规整，全角数字和标点常来自 DOCX，原文不改。
 */
export function containsLabeledSensitiveText(text: string): boolean {
  const normalized = text.normalize("NFKC");
  if (
    id.test(normalized) ||
    email.test(normalized) ||
    account.test(normalized) ||
    finances.test(normalized)
  )
    return true;
  for (const [, value] of normalized.matchAll(phone)) {
    if (value.replace(/\D/gu, "").length >= 7) return true;
  }
  return false;
}
