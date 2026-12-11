/**
 * 图像模型单次生成的结果口径（FR-WRT-13）。主进程 `infra/ai/image-generations`
 * 按这个口径返回：成功时给出可识别的图片字节，失败时给出所处阶段和原因，不带响应原文和密钥。
 */

/** 生图请求、图片下载或结果检查三个阶段之一。 */
export type ImageGenerationPhase = "request" | "download" | "output";

export type ImageModelFailure =
  /** 地址、密钥、模型名、超时或尺寸不合法，请求未发出。 */
  | "invalid_configuration"
  | "cancelled"
  | "timeout"
  | "network"
  /** 上游返回非 2xx；`httpStatus` 给出状态码。 */
  | "http"
  /** 响应或图片超过大小上限。 */
  | "response_limit"
  /** 响应不是带图片地址的 JSON。 */
  | "invalid_response"
  /** 图片地址不在允许范围内，未下载。 */
  | "blocked_url"
  /** 取回的字节不是可识别的图片。 */
  | "unsupported_image";

export interface ImageGenerationFailure {
  phase: ImageGenerationPhase;
  reason: ImageModelFailure;
  httpStatus?: number;
}
