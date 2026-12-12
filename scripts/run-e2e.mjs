// 以真实 Electron 跑 Playwright 端到端测试。
//
// 为什么要包一层：部分开发机的宿主进程会带 ELECTRON_RUN_AS_NODE=1，
// 被 Playwright 启动的 Electron 继承后不再开窗，端到端用例会全部超时失败。
// 这里统一清掉该变量，调用方不必记 env -u 之类的 shell 技巧。

import { spawn } from "node:child_process";
import console from "node:console";
import process from "node:process";

const project = process.argv[2];
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const args = ["playwright", "test"];
if (project) args.push(`--project=${project}`);

const command = process.platform === "win32" ? "npx.cmd" : "npx";
const child = spawn(command, args, { stdio: "inherit", env });

child.on("error", (error) => {
  console.error(`无法启动 Playwright：${error.message}`);
  process.exit(1);
});

child.on("exit", (code, signal) => {
  if (signal) {
    console.error(`Playwright 被信号 ${signal} 终止`);
    process.exit(1);
  }
  process.exit(code ?? 1);
});
