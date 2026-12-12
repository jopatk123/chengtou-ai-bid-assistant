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
  | "storage"
  | "unsupported_image";

export interface ImageGenerationFailure {
  phase: ImageGenerationPhase;
  reason: ImageModelFailure;
  httpStatus?: number;
}

const phaseLabels: Record<ImageGenerationPhase, string> = {
  request: "生图请求",
  download: "图片下载",
  output: "图片检查",
};

const reasonMessages: Record<ImageModelFailure, string> = {
  invalid_configuration: "当前图像模型配置无效。",
  cancelled: "生成已取消。",
  timeout: "图像模型响应超时。",
  network: "无法连接图像模型网关，请检查地址和网络。",
  http: "图像模型网关拒绝了请求。",
  response_limit: "响应超过大小上限。",
  invalid_response: "图像模型返回的格式无法识别。",
  blocked_url: "模型给出的图片地址不在允许范围内。",
  storage: "无法保存图片，请检查项目目录和磁盘空间。",
  unsupported_image: "模型返回的内容不是图片。",
};

/**
 * 生图失败的一句可读说明：主进程把它写进资源的失败原因，
 * 渲染层展示连接测试和生成记录时也用它。
 */
export function imageGenerationMessage(
  failure: ImageGenerationFailure,
): string {
  const status = failure.httpStatus ? ` HTTP ${failure.httpStatus}。` : "";
  return `${phaseLabels[failure.phase]}失败：${reasonMessages[failure.reason]}${status}`;
}
