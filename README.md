# 城投 AI 投标助理

本地单用户桌面工具：读取招标文件，组织目录和事实，生成技术正文与商务表单，导出可在 Word/WPS 中继续编辑的投标文件。

界面外壳已覆盖项目列表、技术标工作台六步、资料库、任务中心和设置。运行 `npm run dev:demo` 可用演示数据浏览这些页面和设计规范，M2 投标模版步骤保留占位。正式构建已接入本地技术标项目，未接入的业务操作置灰并显示原因。[M1-09 工作台与体验](docs/03-实施路线图.md#m1-09-工作台与体验)仍需完成业务接入和验收。合成任务的中断恢复可用 `npm run test:integration` 复验。工作台「添加文件」已支持逐份导入 DOCX，每份原件按内容去重保存，后台提取标题、段落和表格。在右侧「招标原文」可按顺序阅读和搜索；旧项目中的待转换文件可点击「转换原文」。 转换后，在「投标标段」可核对明确编号的标题（如「第二标段：管网维护」），点击出处查看原文，再确认一个标段。在「确认投标范围」核对工作副本的文件、代次和逐块内容后，可锁定版本并完成导入。工作副本保留在项目的 `sources/working/`。改变标段或新增源文件后需重新核对，已锁定版本可复现。 在「招标解析」中可单独执行「项目信息」，从已锁定范围提取明示的项目名称、编号、采购方式和预算金额。每个提取值带原文块出处。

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
| `npm run dev:demo` | 以演示模式启动，界面填充 `renderer/demo/` 的虚构项目，用于看界面和调样式 |
| `npm run build` | 将 main、preload、renderer 构建到 `apps/desktop/out/` |
| `npm run ui:capture` | 构建演示版并截取主要页面的浅色、深色截图到 `test-results/ui-screens/`。端到端测试产物另存于 `test-results/e2e/` |
| `npm test` / `npm run test:integration` | 分别执行 `tests/unit/`、`tests/integration/` 下的 `*.test.ts`；渲染层纯函数的单测在 `tests/unit/renderer/`，骨架阶段允许空套件 |
| `npm run test:e2e` | 重新构建，使用 Playwright 启动真实 Electron，验证本地页面加载、退出和外壳的空状态。需桌面图形环境 |
| `npm run test:e2e:demo` | 构建演示版，用 Electron 验证工作台和任务中心交互。与正式版端到端测试共用构建目录，顺序执行 |

演示数据只在 `--mode demo` 下动态加载，正式构建不包含。正式版可新建技术标项目并从列表重开。当前保存位置固定为 Electron 用户数据目录下的 `projects/<项目 UUID>/`。

干净检出的验收顺序为 `npm ci`、`npm run check`、`npm test`、`npm run test:integration`、`npm run test:e2e`、`npm run test:e2e:demo`。

## 文档怎么读

| 文档 | 负责 | 不负责 |
| --- | --- | --- |
| [功能需求](docs/01-功能需求.md) | 用户能看到什么、必须确认什么、怎样算做完 | 表结构、IPC、工作包排期 |
| [架构与技术路线](docs/02-架构与技术路线.md) | 模块边界、建议的表和 IPC、任务与导出怎么恢复 | 风险登记、样本准备计划 |
| [实施路线图](docs/03-实施路线图.md) | 工作包、依赖、样本、风险和里程碑出口 | 重写行为规则 |
| [模型网关 Key 与调用说明](docs/04-模型网关Key与调用说明.md) | 测试用 Key、模型映射、验证命令与实测记录 | 产品行为与架构契约 |

同一条规则只在一处写全。行为冲突时以功能需求为准，模块划分以架构为准。
