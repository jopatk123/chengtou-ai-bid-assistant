# 城投 AI 投标助理

本地单用户桌面工具：读取招标文件，组织目录和事实，生成技术正文与商务表单，导出可在 Word/WPS 中继续编辑的投标文件。

当前已有可启动的 Electron 空窗口和工程检查工具。业务模块按[架构目录](docs/02-架构与技术路线.md#51-目录结构)预留，空目录用 `.gitkeep` 跟踪。下一步是实现项目的创建与重开，再验证任务中断恢复。

## 本地开发

在仓库根目录使用 Node 24.22.2、npm 11.19.1。使用 nvm 时可运行 `nvm install` 和 `nvm use` 读取 `.nvmrc`。

```sh
npm ci
npm run dev
```

| 命令 | 用途 |
| --- | --- |
| `npm run check` | 检查工程文件的格式、ESLint 规则和 TypeScript 类型 |
| `npm run format` | 格式化工程文件 |
| `npm run build` | 将 main、preload、renderer 构建到 `apps/desktop/out/` |
| `npm test` / `npm run test:integration` | 分别执行 `tests/unit/`、`tests/integration/` 下的 `*.test.ts`，骨架阶段允许空套件 |
| `npm run test:e2e` | 重新构建，使用 Playwright 启动真实 Electron，验证本地页面加载与退出。需桌面图形环境 |

干净检出的验收顺序为 `npm ci`、`npm run check`、`npm test`、`npm run test:integration`、`npm run test:e2e`。

## 文档怎么读

| 文档 | 负责 | 不负责 |
| --- | --- | --- |
| [功能需求](docs/01-功能需求.md) | 用户能看到什么、必须确认什么、怎样算做完 | 表结构、IPC、工作包排期 |
| [架构与技术路线](docs/02-架构与技术路线.md) | 模块边界、建议的表和 IPC、任务与导出怎么恢复 | 风险登记、样本准备计划 |
| [实施路线图](docs/03-实施路线图.md) | 工作包、依赖、样本、风险和里程碑出口 | 重写行为规则 |
| [模型网关 Key 与调用说明](docs/04-模型网关Key与调用说明.md) | 测试用 Key、模型映射、验证命令与实测记录 | 产品行为与架构契约 |

同一条规则只在一处写全。行为冲突时以功能需求为准，模块划分以架构为准。
