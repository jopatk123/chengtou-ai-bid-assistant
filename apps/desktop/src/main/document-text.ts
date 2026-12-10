export function isDocumentCharacter(code: number): boolean {
  return (
    code === 9 ||
    code === 10 ||
    code === 13 ||
    (code >= 32 && code <= 0xd7ff) ||
    (code >= 0xe000 && code <= 0xfffd) ||
    (code >= 0x10000 && code <= 0x10ffff)
  );
}

export function assertDocumentText(value: string): void {
  for (const char of value) {
    if (!isDocumentCharacter(char.codePointAt(0)!))
      throw new Error(
        "草稿中包含无法写入 Word 的字符，请核对项目名、章节或正文。",
      );
  }
}
