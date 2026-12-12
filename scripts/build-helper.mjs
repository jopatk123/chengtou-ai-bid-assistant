import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";

/**
 * 构建 Open XML 助手到 `vendor/openxml-tools/<platform>-<arch>/`（架构 §10.5）。
 *
 * 产物不入库：任何装 .NET 10 SDK 的机器都能自己构建。manifest 记录仓库提交、
 * 目标运行时、二进制哈希和构建时间，供「设置 → 助手」与验收记录核对版本。
 *
 * 用法：`node scripts/build-helper.mjs`
 */

// 目录名用平台标签（架构 §10.5），dotnet 的 RID 用另一套写法（macOS 是 osx-*）。
const { target, rid } = (() => {
  if (process.platform === "darwin" && process.arch === "arm64")
    return { target: "darwin-arm64", rid: "osx-arm64" };
  if (process.platform === "darwin")
    return { target: "darwin-x64", rid: "osx-x64" };
  if (process.platform === "win32")
    return { target: "win-x64", rid: "win-x64" };
  if (process.platform === "linux" && process.arch === "arm64")
    return { target: "linux-arm64", rid: "linux-arm64" };
  if (process.platform === "linux")
    return { target: "linux-x64", rid: "linux-x64" };
  throw new Error(`不支持的平台：${process.platform}-${process.arch}`);
})();

const output = resolve(process.cwd(), "vendor/openxml-tools", target);
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });

execFileSync(
  "dotnet",
  [
    "publish",
    "openxml-helper",
    "-c",
    "Release",
    "-r",
    rid,
    "--self-contained",
    "true",
    "-p:PublishSingleFile=true",
    "-p:IncludeNativeLibrariesForSelfExtract=true",
    "-p:DebugType=none",
    "-o",
    output,
  ],
  { stdio: "inherit" },
);

const binary = join(
  output,
  process.platform === "win32" ? "openxml-helper.exe" : "openxml-helper",
);
const bytes = readFileSync(binary);
const manifest = {
  target,
  rid,
  binary: binary.slice(resolve(process.cwd()).length + 1),
  sha256: createHash("sha256").update(bytes).digest("hex"),
  sizeBytes: statSync(binary).size,
  builtAt: new Date().toISOString(),
  commit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  dotnet: execFileSync("dotnet", ["--version"], { encoding: "utf8" }).trim(),
  protocol: 1,
};
writeFileSync(
  join(output, "manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n",
);
process.stdout.write(
  `已构建 ${target}：${manifest.sizeBytes} 字节，sha256 ${manifest.sha256.slice(0, 12)}…\n`,
);
