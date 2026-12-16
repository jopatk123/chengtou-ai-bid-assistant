# 城投 AI 投标助理

桌面应用：导入招标文件后，由 AI 起草技术标与商务回填，人工只负责核对、修改和兜底。导出为 Word（DOCX）。

支持三种工作模式：完整投标、独立技术标、独立商务标。

## 工作流

1. 导入招标文件
2. 招标解析
3. 确认目录
4. 投标模版（商务回填时使用）
5. 核对项目事实
6. 写作与回填
7. 复核并导出 Word

## 环境

- Node.js 24（见 `.nvmrc`）
- npm 11
- 构建 Open XML 助手需要 [.NET 10 SDK](https://dotnet.microsoft.com/download)

文本 / 图像模型在应用内「设置」配置。网关地址、Key 与推荐模型见 [docs/04-模型网关Key与调用说明.md](docs/04-模型网关Key与调用说明.md)。

## 开发

```sh
npm ci
npm run dev          # 正式入口
npm run dev:demo     # 演示数据
```

常用检查：

```sh
npm run check              # 格式、lint、类型
npm test                   # 单元测试
npm run test:integration   # 集成测试
```

打包：

```sh
node scripts/build-helper.mjs   # 先构建 Word 助手
npm run package:mac             # macOS arm64
npm run package:win             # Windows x64
```

产物在 `release/`。

## 目录

| 路径 | 说明 |
| --- | --- |
| `apps/desktop` | Electron 桌面应用 |
| `packages/contracts` | 前后端共享类型与约定 |
| `packages/prompts` | 提示词 |
| `openxml-helper` | Word 读写助手（.NET） |
| `docs/` | 模型配置与验证记录 |
