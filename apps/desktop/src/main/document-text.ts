export function assertDocumentText(value: string): void {
  for (const char of value) {
    const n = char.codePointAt(0)!;
    if (!(
      n === 9 ||
      n === 10 ||
      n === 13 ||
      (n >= 32 && n <= 0xd7ff) ||
      (n >= 0xe000 && n <= 0xfffd) ||
      (n >= 0x10000 && n <= 0x10ffff)
    ))
      throw new Error(
        "草稿中包含无法写入 Word 的字符，请核对项目名、章节或正文。",
      );
  }
}
