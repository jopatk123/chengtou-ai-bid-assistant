const latin = /[A-Za-z0-9()[\]{}<>=/\\"',.;:%$#@!?&*+-]/;
const newItem = /^[①②③④⑤⑥⑦⑧⑨⑩]/u;

/**
 * 招标原文从窄表、PDF 折行抽出来时，经常被切成每行两三个字。
 * 展示时拼回段落；空行和①②③分项仍单独成行。
 */
export function readableExtractedText(text: string) {
  const lines = text.split(/\r\n|[\r\n\u0085\u2028\u2029]/u);
  let result = "";
  let gap = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (result) gap = true;
      continue;
    }
    if (!result) {
      result = line;
      gap = false;
      continue;
    }
    if (gap) {
      result += "\n\n" + line;
      gap = false;
      continue;
    }
    const previous = result.slice(result.lastIndexOf("\n") + 1);
    if (/[。！？]$/u.test(previous) || newItem.test(line)) {
      result += "\n" + line;
      continue;
    }
    const glue =
      latin.test(previous.at(-1) ?? "") && latin.test(line.at(0) ?? "")
        ? " "
        : "";
    result += glue + line;
  }
  return result.replace(/([。！？；;])\s*(?=[①②③④⑤⑥⑦⑧⑨⑩])/gu, "$1\n");
}

export const readableCriterion = readableExtractedText;
