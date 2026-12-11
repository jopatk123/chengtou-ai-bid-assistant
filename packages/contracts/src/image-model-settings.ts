import type { ImageFormat } from "./asset";
import type { ImageGenerationFailure } from "./image-generation";
import type { FigureSize } from "./section-figure";

/** 图像并发上限：默认 2（NFR-09），越界值保存时被拒绝（FR-SET-04）。 */
export const IMAGE_CONCURRENCY = { min: 1, max: 4, default: 2 } as const;

/** 渲染层可见的图像模型配置；密钥只留在主进程（架构 §12.2）。 */
export interface ImageModelPreferences {
  baseUrl: string;
  model: string;
  /** 默认版式比例：资源没有被当前正文引用时按它请求。 */
  defaultSize: FigureSize;
  timeoutMs: number;
  /** 同时进行的生图请求数上限；超出的请求排队。 */
  concurrency: number;
}

export type ImageModelSettings =
  | {
      status: "ready";
      revision: string;
      recovered: boolean;
      model: ImageModelPreferences;
    }
  | { status: "empty"; revision: string }
  | { status: "unreadable" };

export interface SaveImageModelSettings {
  expectedRevision: string;
  model: ImageModelPreferences;
  /** 省略时只在同一服务沿用已保存的密钥。 */
  apiKey?: string;
}

export type SaveImageModelResult =
  | {
      status: "saved";
      settings: Extract<ImageModelSettings, { status: "ready" }>;
    }
  | {
      status:
        "changed" | "invalid" | "key_required" | "unreadable" | "write_failed";
    };

/** 连接测试会实际生成一张图并消耗额度；图片不落盘，只回摘要（FR-SET-02、FR-SET-03）。 */
export type ImageModelTestResult =
  | {
      status: "ready";
      elapsedMs: number;
      image: {
        format: ImageFormat;
        width: number;
        height: number;
        sizeBytes: number;
      };
    }
  | { status: "unavailable" | "changed" }
  | ({ status: "failed"; elapsedMs: number } & ImageGenerationFailure);
