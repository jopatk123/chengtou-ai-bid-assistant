# Open XML 助手

随本仓库维护的 .NET 10 控制台程序。当前产品抽章、扫描、回填、合册仍在 Node 完成；助手提供只读块结构、按块抽章和按块写段落文本。线协议与动作返回值见 `packages/contracts/src/openxml.ts`，本页写启动、通信和产物约定。

## 约定

- 启动：`openxml-helper --workspace <项目目录>`，长期驻留，一次一个任务。
- 通信：stdin/stdout 各一行 UTF-8 JSON；启动后先写一条 `ready`，每个任务回一条 `done`。
- 任务目录：`<项目>/openxml-jobs/<job>/`，`request.json` 由主进程写入，`result.json` 由本程序写入；结果先写临时文件再改名。
- 失败：`result.json` 里 `ok:false`，`error.kind` 为 `business`（请求或数据问题）或 `environment`（运行环境问题）；`done` 行带上同一个 `errorKind`。
- 路径：请求里的路径一律是项目相对路径，越出工作区的路径直接拒绝。

```json
{"v":1,"type":"ready","protocol":1,"runtime":".NET 10.0.x","version":"0.1.0"}
{"v":1,"type":"run","job":"20261212120000-a1b2c3"}
{"v":1,"type":"done","job":"20261212120000-a1b2c3","ok":true,"errorKind":null}
```

## 已实现动作

| 动作 | 用途 | 请求 | 结果 |
| --- | --- | --- | --- |
| `ping` | 健康检查，报版本、运行时、系统与工作区 | `{}` | `version` / `protocol` / `runtime` / `os` / `architecture` / `workspace` |
| `list-blocks` | 按文档顺序列出 DOCX 的段落与表格，供模版章节定位块区间 | `{ "path": "template/v1/bid.docx" }` | `path` / `count` / `blocks[]`（`index`、`kind`、`style`、`level`、`text`、`rows`、`cells`） |
| `extract-range` | 按块序号抽出段落和表格，写成新的 DOCX，保留分节 | `{ "path": "…", "start": 0, "end": 4, "output": "…" }` | `path` / `output` / `start` / `end` |
| `write-text` | 把指定段落块写成纯文本，保留段落属性；表格块拒绝 | `{ "path": "…", "index": 0, "text": "…", "output": "…" }` | `path` / `index` / `characters` |

## 构建

```sh
node scripts/build-helper.mjs
```

产物写入 `vendor/openxml-tools/<平台>-<架构>/`，并写 `manifest.json`（提交、目标运行时、哈希、构建时间、协议版本）。产物不入库；任何装 .NET 10 SDK 的机器都能自己构建。需要 .NET 10 SDK 才能构建，运行安装包时不依赖 .NET（自包含发布）。

开发时可把 `OPENXML_HELPER_PATH` 指向别的二进制覆盖默认查找。

## 验证

```sh
npm run test:integration -- openxml-helper
```

没有助手二进制时，真实助手用例自动跳过；`ping`、`list-blocks`、`extract-range`、`write-text` 的协议、任务目录清理和失败现场各有用例覆盖。施工合册输出不依赖本助手。
