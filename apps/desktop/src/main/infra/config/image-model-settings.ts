import {
  FIGURE_IMAGE_PIXELS,
  IMAGE_CONCURRENCY,
  isFigureSize,
  type FigureSize,
  type ImageModelPreferences,
  type ImageModelTestResult,
} from "@chengtou/contracts";
import {
  generateImage,
  imageEndpoint,
  type ImageModel,
} from "../ai/image-generations";
import { ModelSettingsStore } from "./model-settings-store";

/** 连接测试由本模块发出，结果只有就绪和失败两种。 */
type ImageModelProbe = Extract<
  ImageModelTestResult,
  { status: "ready" | "failed" }
>;

type StoredImageModel = ImageModel & {
  defaultSize: FigureSize;
  concurrency: number;
};

const TEST_PROMPT = "测试图：浅色背景上的一个简单几何图形，不含文字。";

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseModel(value: unknown): StoredImageModel | undefined {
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

function preferences(model: StoredImageModel): ImageModelPreferences {
  const { baseUrl, model: name, defaultSize, timeoutMs, concurrency } = model;
  return { baseUrl, model: name, defaultSize, timeoutMs, concurrency };
}

/**
 * 实际生成一张测试图（FR-SET-02、FR-SET-03）：按默认比例请求，图片不落盘，
 * 只回格式、尺寸和字节数；失败不改配置。
 */
async function probe(
  model: StoredImageModel,
  send: typeof generateImage,
): Promise<ImageModelProbe> {
  const result = await send(
    model,
    TEST_PROMPT,
    FIGURE_IMAGE_PIXELS[model.defaultSize],
  );
  if (!result.ok)
    return {
      status: "failed",
      elapsedMs: result.elapsedMs,
      phase: result.phase,
      reason: result.reason,
      ...(result.httpStatus !== undefined && { httpStatus: result.httpStatus }),
    };
  return {
    status: "ready",
    elapsedMs: result.elapsedMs,
    image: { ...result.image, sizeBytes: result.bytes.byteLength },
  };
}

/** 图像模型配置：`user_config.json` 的 `imageModel` 段，含图像并发上限（FR-SET-04）。 */
export class ImageModelSettingsStore extends ModelSettingsStore<
  StoredImageModel,
  ImageModelPreferences,
  ImageModelProbe
> {
  constructor(folder: string, send: typeof generateImage = generateImage) {
    super(folder, "imageModel", parseModel, preferences, (model) =>
      probe(model, send),
    );
  }
}
