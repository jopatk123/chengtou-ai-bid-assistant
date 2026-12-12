import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import type { OpenXmlManifest } from "@chengtou/contracts";

/**
 * 助手二进制的定位（架构 §10.5）。
 *
 * 开发态读 `vendor/openxml-tools/<platform>-<arch>/`（`scripts/build-helper.mjs` 产出，
 * 不入库）；测试或临时验证可用 `OPENXML_HELPER_PATH` 指到别处的二进制。
 * 找不到时返回 `null`，由调用方给出「先构建助手」的说明，而不是抛得满屏都是。
 */

export type HelperTarget =
  "darwin-arm64" | "darwin-x64" | "win-x64" | "linux-arm64" | "linux-x64";

export function helperTarget(): HelperTarget {
  if (process.platform === "darwin" && process.arch === "arm64")
    return "darwin-arm64";
  if (process.platform === "darwin") return "darwin-x64";
  if (process.platform === "win32") return "win-x64";
  if (process.platform === "linux" && process.arch === "arm64")
    return "linux-arm64";
  if (process.platform === "linux") return "linux-x64";
  throw new Error(`不支持的平台：${process.platform}-${process.arch}`);
}

export interface HelperLocation {
  binary: string;
  manifest: OpenXmlManifest | null;
}

/** 安装版只认随包资源，开发版可从仓库根目录或 desktop 工作区启动。 */
export function locateHelper(root = process.cwd()): HelperLocation | null {
  if (process.resourcesPath && !process.defaultApp)
    return helperIn(join(process.resourcesPath, "openxml-tools"));
  const override = process.env.OPENXML_HELPER_PATH;
  if (override && existsSync(override))
    return { binary: override, manifest: readManifest(dirname(override)) };
  const workspace = resolve(root, "../..");
  const repo =
    resolve(workspace, "apps/desktop") === resolve(root) ? workspace : root;
  return helperIn(resolve(repo, "vendor/openxml-tools"));
}

function helperIn(tools: string): HelperLocation | null {
  const directory = join(tools, helperTarget());
  const binary = join(
    directory,
    process.platform === "win32" ? "openxml-helper.exe" : "openxml-helper",
  );
  if (!existsSync(binary)) return null;
  return { binary, manifest: readManifest(directory) };
}

function readManifest(directory: string): OpenXmlManifest | null {
  const path = join(directory, "manifest.json");
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as OpenXmlManifest;
  } catch {
    return null;
  }
}
