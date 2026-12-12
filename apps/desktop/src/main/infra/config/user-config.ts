import { createHmac, randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { validModelSections } from "./model-config-validation";

type Document = Record<string, unknown>;
type Read =
  | { status: "missing" | "invalid" }
  | { status: "loaded"; document: Document; raw: string };

/** 一份可用的配置：来自主文件，或主文件不可用时来自备份。 */
export type UserConfig = {
  document: Document;
  raw: string;
  recovered: boolean;
};

function object(value: unknown): value is Document {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readDocument(path: string): Read {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    return {
      status:
        error instanceof Error && "code" in error && error.code === "ENOENT"
          ? "missing"
          : "invalid",
    };
  }
  try {
    const document: unknown = JSON.parse(raw);
    return object(document)
      ? { status: "loaded", document, raw }
      : { status: "invalid" };
  } catch {
    return { status: "invalid" };
  }
}

function writeDocument(path: string, raw: string): void {
  const temp = path + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(temp, raw, { mode: 0o600, flag: "wx" });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

/**
 * 读本机配置（FR-SET-07、FR-SET-08）。`usable` 判断这份配置里的相关段落是否可用：
 * 主文件不可用时回退到备份；两者都不存在时按空配置开始；否则返回 `undefined`。
 */
export function loadUserConfig(
  folder: string,
  section: string,
  usable: (document: Document) => boolean,
): UserConfig | undefined {
  const current = readDocument(join(folder, "user_config.json"));
  if (current.status === "loaded" && usable(current.document))
    return { ...current, recovered: false };
  const backup = readDocument(join(folder, "user_config.backup.json"));
  if (backup.status === "loaded" && usable(backup.document)) {
    // 主文件仍能解析时，只从备份取损坏的段，保留另一模型和其他设置的最新版本。
    const document =
      current.status === "loaded"
        ? { ...current.document, [section]: backup.document[section] }
        : backup.document;
    return { document, raw: backup.raw, recovered: true };
  }
  if (current.status === "missing" && backup.status === "missing")
    return { document: {}, raw: "", recovered: false };
  return undefined;
}

/**
 * 原子替换主文件；替换前把上一份有效内容写成备份，修复损坏时保留那份备份。
 * 写入失败时返回 `undefined`，原文件保持不变。
 */
export function saveUserConfig(
  folder: string,
  current: UserConfig,
  document: Document,
): UserConfig | undefined {
  const raw = JSON.stringify(document, null, 2) + "\n";
  try {
    mkdirSync(folder, { mode: 0o700, recursive: true });
    if (
      !current.recovered &&
      current.raw &&
      validModelSections(current.document)
    )
      writeDocument(join(folder, "user_config.backup.json"), current.raw);
    writeDocument(join(folder, "user_config.json"), raw);
  } catch {
    return undefined;
  }
  return { document, raw, recovered: false };
}

/**
 * 某一段配置的修订号：只随这一段的内容和来源文件变化，
 * 其他段落保存后不会让本段的乐观并发失效。
 */
export function sectionRevision(
  secret: Uint8Array,
  config: UserConfig,
  section: unknown,
): string {
  return createHmac("sha256", secret)
    .update(config.recovered ? "backup\n" : "primary\n")
    .update(JSON.stringify(section ?? null))
    .digest("hex");
}
