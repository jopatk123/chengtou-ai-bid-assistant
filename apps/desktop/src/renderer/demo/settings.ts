import type { AppSettings } from "../queries/settings";

const GATEWAY = "https://token.ctxjj.com:8443/v1";

export const settings: AppSettings = {
  textModels: [
    {
      id: "tm-1",
      name: "城投模型网关",
      baseUrl: GATEWAY,
      model: "deepseek-flash",
      apiKeyMasked: "sk-••••••••••••3f9a",
      active: true,
      contextLimit: 128_000,
      structuredOutput: true,
      lastTest: {
        ok: true,
        at: "2026-12-09T08:12:00+08:00",
        durationMs: 1_240,
        summary: "返回「可用」，用时正常",
      },
    },
    {
      id: "tm-2",
      name: "备用 · 本地 OpenAI 兼容服务",
      baseUrl: "http://127.0.0.1:8000/v1",
      model: "qwen-72b-instruct",
      apiKeyMasked: null,
      active: false,
      contextLimit: 32_000,
      structuredOutput: false,
      lastTest: {
        ok: false,
        at: "2026-12-08T17:40:00+08:00",
        durationMs: 3_000,
        summary: "连接被拒绝：本机 8000 端口无服务，请先启动后重试",
      },
    },
  ],
  imageModels: [
    {
      id: "im-1",
      name: "城投模型网关 · 豆包生图",
      baseUrl: GATEWAY,
      model: "doubao-seedream-5-0-flash-260915",
      apiKeyMasked: "sk-••••••••••••3f9a",
      active: true,
      defaultSize: "wide",
      lastTest: {
        ok: true,
        at: "2026-12-09T08:13:00+08:00",
        durationMs: 14_600,
        summary: "生成 1920×1080 测试图 1 张",
      },
    },
  ],
  limits: {
    writingConcurrency: 6,
    planningConcurrency: 4,
    imageConcurrency: 2,
    requestTimeoutSec: 120,
    maxRetries: 3,
  },
  parsing: { mode: "local", ocrPath: null },
  defaults: {
    totalWords: 30_000,
    sectionWords: 1_500,
    figureRatio: 0.3,
    figureMethods: ["ai_image", "mermaid"],
    tablePreference: "balanced",
    missingStrategy: "placeholder",
    styleTemplate: "城投技术标 · 宋体小四",
  },
  configFile: {
    path: "~/Library/Application Support/ChengtouBidAssistant/config/user_config.json",
    savedAt: "2026-12-09T08:14:00+08:00",
    backupAt: "2026-12-08T17:42:00+08:00",
  },
};
