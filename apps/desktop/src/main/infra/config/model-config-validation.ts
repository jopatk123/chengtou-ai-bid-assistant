import {
  IMAGE_CONCURRENCY,
  isFigureSize,
  type FigureSize,
} from "@chengtou/contracts";
import { imageEndpoint, type ImageModel } from "../ai/image-generations";
import { modelEndpoint, type TextModel } from "../ai/chat-completions";

export type StoredImageModel = ImageModel & {
  defaultSize: FigureSize;
  concurrency: number;
};

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseImageModel(value: unknown): StoredImageModel | undefined {
  if (!object(value)) return;
  const { baseUrl, apiKey, model, defaultSize, timeoutMs, concurrency } = value;
  if (
    typeof baseUrl !== "string" ||
    typeof apiKey !== "string" ||
    typeof model !== "string" ||
    typeof defaultSize !== "string" ||
    !isFigureSize(defaultSize) ||
    typeof timeoutMs !== "number" ||
    typeof concurrency !== "number" ||
    !Number.isSafeInteger(concurrency) ||
    concurrency < IMAGE_CONCURRENCY.min ||
    concurrency > IMAGE_CONCURRENCY.max
  )
    return;
  if (baseUrl.length > 2048 || model.length > 200 || apiKey.length > 8192)
    return;

  const config = {
    baseUrl: baseUrl.trim(),
    apiKey,
    model: model.trim(),
    defaultSize,
    timeoutMs,
    concurrency,
  };
  if (imageEndpoint(config)) return config;
}

export function parseTextModel(value: unknown): TextModel | undefined {
  if (!object(value)) return;
  const { baseUrl, apiKey, model, jsonMode, timeoutMs } = value;
  if (
    typeof baseUrl !== "string" ||
    typeof apiKey !== "string" ||
    typeof model !== "string" ||
    typeof timeoutMs !== "number" ||
    typeof jsonMode !== "boolean"
  )
    return;
  if (baseUrl.length > 2048 || model.length > 200 || apiKey.length > 8192)
    return;

  const config = {
    baseUrl: baseUrl.trim(),
    apiKey,
    model: model.trim(),
    jsonMode,
    timeoutMs,
  };
  if (modelEndpoint(config)) return config;
}

/** 含损坏段的文件不得覆盖上一次有效的备份。 */
export function validModelSections(document: Record<string, unknown>) {
  return (
    (document.textModel === undefined ||
      !!parseTextModel(document.textModel)) &&
    (document.imageModel === undefined ||
      !!parseImageModel(document.imageModel))
  );
}
