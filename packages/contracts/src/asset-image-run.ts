import type { AssetKind, ImageFormat } from "./asset";
import type { ImageGenerationFailure } from "./image-generation";
import type { ModelRunStatus } from "./model-run";

export type AssetImageRunStatus = ModelRunStatus;

export interface RegenerateAssetRequest {
  /** 渲染层为这次生成签发的运行编号；重复提交同一个编号时返回已有记录。 */
  runId: string;
  /** 用户确认的图像模型配置修订号。 */
  settingsRevision: string;
  /** 用户核对过的资源版本及请求像素尺寸。 */
  expectedUpdatedAt: string;
  expectedSize: string;
}

export interface AssetImageRunSummary {
  id: string;
  assetId: string;
  status: AssetImageRunStatus;
  startedAt: string;
  finishedAt?: string;
  model: string;
  /** 请求图像模型时的像素尺寸，如 1920x1080。 */
  size: string;
  elapsedMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  failure?: ImageGenerationFailure;
  output?: {
    sha256: string;
    format: ImageFormat;
    width: number;
    height: number;
    sizeBytes: number;
  };
}

export type RegenerateAssetResult =
  | { status: "stored"; run: AssetImageRunSummary }
  | { status: "unsupported"; kind: AssetKind }
  | {
      status:
        | "model_unavailable"
        | "settings_changed"
        | "sensitive_material"
        | "invalid_request"
        | "already_running"
        | "not_found"
        /** 排队期间资源记录或模型配置变了：请求未发出，没有运行记录。 */
        | "input_changed"
        /** 排队等待时被取消：请求未发出，没有运行记录。 */
        | "cancelled";
    };

/** 任务中心里的一条图片生成记录（FR-TSK-06）。 */
export interface AssetImageTask extends AssetImageRunSummary {
  projectId: string;
  projectName: string;
  /** 送进图像模型的提示词，即生成时的配图图意。 */
  prompt: string;
  /** 资源所属小节；资源已删除时没有。 */
  nodeId?: string;
  dismissedAt?: string;
}
