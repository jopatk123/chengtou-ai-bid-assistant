# 阶段 0 验证记录

## V0-3 文本模型初测 · 2026-12-11

使用自编的道路照明巡检材料，包含一条服务期限、一条评分要求，无实际项目或公司数据。通过主进程文本调用层请求已配置的测试网关，使用 `deepseek-flash`、`writing.section:v1`、`json_object`，最多 4096 输出 tokens，超时 45 秒。两次独立调用均未重试。服务返回了非空正文、合法 JSON 和已知出处编号，应用的提示词响应校验通过。

| 样本 | 首次校验 | 耗时 | 输入 tokens | 输出 tokens |
| --- | --- | --- | --- | --- |
| 道路照明巡检章节，首测 | 通过 | 4433 ms | 327 | 999 |
| 同样本，脚本复跑 | 通过，命中两个出处 | 1602 ms | 327 | 179 |

将测试网关的兼容地址、文本 Key 和模型名注入 `BID_MODEL_URL`、`BID_MODEL_KEY`、`BID_MODEL_NAME` 环境变量，再运行 `node scripts/probe-section-model.mjs`。脚本只打印状态、耗时、用量和通过校验的出处编号。

## V0-3 文本端到端实测 · 2026-12-11

使用同一测试网关和 JSON 对象模式，运行 `node scripts/run-phase-0-text.mjs`。脚本使用三个独立的合成样本，每个仅请求一次，未修复或重试。

| 样本 | 验证结果 | 耗时 | 输入 tokens | 输出 tokens |
| --- | --- | --- | --- | --- |
| 道路照明巡检章节（`writing.section:v2`） | 命中两个出处，带表题的 Markdown 转为受限 HTML 并导出 DOCX | 6326 ms | 419 | 1344 |
| 技术评分项存在 | 正确提取「巡检计划」、8 分和原文编号 | 759 ms | 168 | 90 |
| 技术评分项未提及 | 返回缺值状态、空值和无出处 | 1052 ms | 168 | 89 |

成功后生成 `test-results/phase-0/v0-3-model-text.docx`。ZIP 校验和文档 XML 检查通过，包含 1 个原生 Word 表格、每行 2 列、共 3 行（含表头）。

WPS Office 12.1.26046 在 macOS arm64 打开该 DOCX，进入正文编辑界面且未出现文档修复提示。标题、正文、表题和两列三行的表格均可见。WPS 同时显示应用上次退出的数据恢复提示，未指向本样稿。

真实模型的结构、出处、受限正文及本地 Word 写入链路已经验证。Open XML 助手尚无源码基线。图像独立验证见下一节。V0-3 的完整通过标准见[实施路线图](../03-实施路线图.md#35-v0-3-模型输出)。

## V0-3 图像模型与嵌入预检 · 2026-12-11

使用测试网关的 `doubao-seedream-5-0-flash-260915` 生成一张自编道路照明插图。请求尺寸为 1920 × 1080，返回 JPEG，实际尺寸相符，原件 309,224 字节。生成耗时 11,653 毫秒，重试 0 次。原图通过短期火山 TOS 地址取回，嵌入时按原长宽比写入 Word 原生图片。

```sh
node --input-type=module -e 'const { runnerImport } = await import("vite"); const { resolve } = await import("node:path"); await runnerImport(resolve("scripts/phase-0-image.ts"), { configFile: false });'
```

生成时注入 `BID_IMAGE_URL` 和 `BID_IMAGE_KEY`；只重做嵌入时，将 `BID_IMAGE_INPUT` 设为已下载 JPEG 或 PNG 的本机路径。样稿输出 `test-results/phase-0/v0-3-image.docx`。

LibreOffice 26.8.2.2 成功导出单页 PDF，页面上的道路和灯杆完整可见。图片重新采样至 1639 × 922，仍保持 16:9 比例。目标 WPS 和应用内生图、资源管理待验证。

## V0-1 页码域预检 · 2026-12-11

使用下列命令生成原版和改版样稿。样稿含一页不编号的前置页、从 1 开始编号的正文、三章、重复表头的跨页表格、TOC 域，以及章节和表格起止位置的 PAGEREF 域。改版在第二章之前增补 45 个段落。

```sh
node --input-type=module -e 'const { runnerImport } = await import("vite"); const { resolve } = await import("node:path"); await runnerImport(resolve("scripts/phase-0-pages.ts"), { configFile: false });'
```

样稿分别保存在 `test-results/phase-0/v0-1-original.docx` 和 `test-results/phase-0/v0-1-revised.docx`。使用 LibreOffice 26.8.2.2 无界面导出 PDF，按正文页脚与书签文字所在页面核对。

| 样稿 | 物理页数 | 章节正文页 | 「现场巡检」引用 | 「表格范围」引用 |
| --- | --- | --- | --- | --- |
| 原版 | 5 | 1、2、4 | 第 2 页 | 第 2–3 页 |
| 改版 | 6 | 1、3、5 | 第 3 页 | 第 3–4 页 |

PDF 预检确认两份样稿都从正文第 1 页起编号，表头在跨页后重复，三处 PAGEREF 编号随分页变化。LibreOffice 的无界面导出保留了目录域的「未更新目录」缓存，PDF 图像中的中文字体存在缺字。WPS 的域更新、目录正确率和版式验收仍待桌面验证。
