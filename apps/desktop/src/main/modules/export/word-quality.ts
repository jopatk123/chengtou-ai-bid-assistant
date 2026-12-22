import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, posix } from "node:path";
import { pathToFileURL } from "node:url";
import JSZip from "jszip";
import type { WordQuality } from "@chengtou/contracts";
import { parseXml, descendants } from "../../infra/openxml/xml-node";
import { loadPdfjs } from "../../infra/content/pdf-blocks";

export async function inspectWord(buffer: Buffer): Promise<WordQuality> {
  const zip = await JSZip.loadAsync(buffer, { checkCRC32: true });
  const part = async (path: string) =>
    parseXml((await zip.file("word/" + path)?.async("string")) ?? "");
  const doc = await part("document.xml");
  if (!descendants(doc, "w:body").length) throw Error("归档 Word 缺少正文");
  const tables = descendants(doc, "w:tbl");
  const issues: string[] = [];
  const styles = new Set(
    descendants(await part("styles.xml"), "w:style").map(
      (n) => n.attrs["w:styleId"],
    ),
  );
  const missing = new Set(
    ["w:pStyle", "w:rStyle", "w:tblStyle"]
      .flatMap((name) => descendants(doc, name).map((n) => n.attrs["w:val"]))
      .filter((id) => !styles.has(id)),
  );
  if (missing.size)
    issues.push("未找到引用样式，核对分栏与字体：" + [...missing].join("、"));
  tables.forEach((t, i) => {
    const rows = descendants(t, "w:tr");
    if (rows.length >= 10 && !descendants(rows[0], "w:tblHeader").length)
      issues.push(
        "表 " + (i + 1) + " 共 " + rows.length + " 行，未设置跨页重复表头",
      );
  });
  const rels = new Map(
    descendants(await part("_rels/document.xml.rels"), "Relationship").map(
      (n) => [n.attrs.Id, n.attrs.Target],
    ),
  );
  const images = descendants(doc, "a:blip").map((n) => n.attrs["r:embed"]);
  const lost = images.filter((id) => {
    const target = rels.get(id);
    return !target || !zip.file(posix.resolve("/word", target).slice(1));
  });
  if (lost.length) issues.push("图片关系或文件缺失 " + lost.length + " 处");
  const text = descendants(doc, "w:t")
    .map((n) => n.text)
    .join("");
  const pending = text.match(/【待(?:补齐|填写|核实|复核|确认)/gu)?.length ?? 0;
  if (pending) issues.push("正文含待填或复核标记 " + pending + " 处");
  if (text.includes("目录待更新"))
    issues.push("目录待更新，请在目标软件更新域并核对页码");
  return { tables: tables.length, images: images.length, pages: null, issues };
}

async function inspectPages(data: Buffer) {
  const pdf = await loadPdfjs();
  const task = pdf.getDocument({
    data: new Uint8Array(data),
    useWorkerFetch: false,
    disableFontFace: true,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    let suspicious = 0;
    const blank: number[] = [],
      overflow: number[] = [],
      broken: number[] = [],
      pending: number[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const items = (await page.getTextContent()).items.filter(
        (t) => "str" in t,
      );
      const text = items
        .map((t) => t.str)
        .join("")
        .replace(/\s/gu, "");
      if (/([\p{Script=Han}])\1{10,}/u.test(text)) suspicious++;
      if (/^(?:第?[-—\d/]+页?)?$/u.test(text)) {
        const ops = await page.getOperatorList();
        if (
          !ops.fnArray.some((n) =>
            [
              pdf.OPS.paintImageXObject,
              pdf.OPS.paintInlineImageXObject,
              pdf.OPS.paintImageMaskXObject,
            ].includes(n),
          )
        )
          blank.push(i);
      }
      if (
        items.some(
          (t) =>
            t.str.trim() &&
            (t.transform[4] < page.view[0] - 2 ||
              t.transform[4] + t.width > page.view[2] + 2),
        )
      )
        overflow.push(i);
      if (
        /错误[!！]未找到引用源|Error!Referencesourcenotfound|Error!Bookmarknotdefined|错误[!！]未定义书签/iu.test(
          text,
        )
      )
        broken.push(i);
      if (/【待(?:填写|核实|复核|确认|补齐)/u.test(text)) pending.push(i);
      page.cleanup();
    }
    const issues: string[] = [];
    if (suspicious)
      issues.push(
        "试排中文疑似缺字，请检查本机字体和原件，页码定位可能不完整。",
      );
    for (const [label, nums] of [
      ["疑似空白", blank],
      ["文字超出纸张", overflow],
      ["引用域报错", broken],
      ["含待填或复核标记", pending],
    ] as const)
      if (nums.length) issues.push(label + " · 第 " + nums.join("、") + " 页");
    return { pages: doc.numPages, issues };
  } finally {
    await task.destroy();
  }
}

export async function checkWordQuality(path: string) {
  const data = await readFile(path);
  const result = await inspectWord(data);
  const dir = await mkdtemp(join(tmpdir(), "bid-word-"));
  try {
    const input = join(dir, "input.docx");
    await writeFile(input, data);
    const env = { ...process.env };
    // macOS 的后台转换进程可能只看到应用内字体，造成中文空白。
    if (process.platform === "darwin" && !env.FONTCONFIG_FILE) {
      env.FONTCONFIG_FILE = join(dir, "fonts.conf");
      const escape = (v: string) =>
        v.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
      await writeFile(
        env.FONTCONFIG_FILE,
        `<fontconfig><dir>/System/Library/Fonts</dir><dir>/Library/Fonts</dir><dir>${escape(homedir())}/Library/Fonts</dir><cachedir>${escape(dir)}/fonts</cachedir></fontconfig>`,
      );
    }
    const candidates =
      process.platform === "darwin"
        ? ["/Applications/LibreOffice.app/Contents/MacOS/soffice", "soffice"]
        : process.platform === "win32"
          ? [
              join(
                process.env.ProgramFiles ?? "C:\\Program Files",
                "LibreOffice",
                "program",
                "soffice.com",
              ),
              "soffice.com",
            ]
          : ["soffice"];
    for (const exe of candidates) {
      try {
        await promisify(execFile)(
          exe,
          [
            "-env:UserInstallation=" + pathToFileURL(join(dir, "profile")).href,
            "--headless",
            "--convert-to",
            "pdf",
            "--outdir",
            dir,
            input,
          ],
          { env, timeout: 90000, windowsHide: true },
        );
        const rendered = await inspectPages(
          await readFile(join(dir, "input.pdf")),
        );
        result.pages = rendered.pages;
        result.issues.push(...rendered.issues);
        return result;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") break;
      }
    }
    result.issues.push(
      "仅完成结构检查，未找到 LibreOffice 或分页失败，请手动核对分页。",
    );
    return result;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
