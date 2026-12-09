import { useQuery } from "@tanstack/react-query";
import { dataSource } from "./dataSource";
import type { MissingStrategy } from "./facts";
import type { FigureGeneration, FigureSize } from "./writing";

/** 最近一次连接测试（FR-SET-03）：只保留耗时与摘要，不回显密钥。 */
export type ConnectionTest = {
  ok: boolean;
  at: string;
  durationMs: number;
  summary: string;
};

/** 模型档案（FR-SET-01、FR-SET-02）。密钥只以脱敏形式到达界面。 */
export type ModelProfile = {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  apiKeyMasked: string | null;
  active: boolean;
  lastTest?: ConnectionTest;
};

export type TextModelProfile = ModelProfile & {
  contextLimit: number;
  structuredOutput: boolean;
};

export type ImageModelProfile = ModelProfile & {
  defaultSize: FigureSize;
};

/** 并发、超时与重试（FR-SET-04、NFR-09）。 */
export type RuntimeLimits = {
  writingConcurrency: number;
  planningConcurrency: number;
  imageConcurrency: number;
  requestTimeoutSec: number;
  maxRetries: number;
};

export type ParseMode = "local" | "mineru";

/** 文件解析方式（FR-SET-05）；MinerU 与 OCR 属于 M3。 */
export type ParsingSettings = {
  mode: ParseMode;
  ocrPath: string | null;
};

export type TablePreference = "few" | "balanced" | "many";

/** 新建项目带入的生成默认值（FR-SET-06）。 */
export type GenerationDefaults = {
  totalWords: number;
  sectionWords: number;
  figureRatio: number;
  figureMethods: FigureGeneration[];
  tablePreference: TablePreference;
  missingStrategy: MissingStrategy;
  styleTemplate: string;
};

/** 本机配置文件状态（FR-SET-07、FR-SET-08）。 */
export type ConfigFileState = {
  path: string;
  savedAt: string;
  backupAt: string | null;
};

export type AppSettings = {
  textModels: TextModelProfile[];
  imageModels: ImageModelProfile[];
  limits: RuntimeLimits;
  parsing: ParsingSettings;
  defaults: GenerationDefaults;
  configFile: ConfigFileState;
};

export function useSettings() {
  return useQuery({
    queryKey: ["settings"],
    queryFn: async () => (await dataSource()).getSettings(),
  });
}
