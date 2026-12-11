import type {
  ImageGenerationFailure,
  ImageModelFailure,
  ImageModelTestResult,
} from "@chengtou/contracts";

export const imageModelSettingsKey = ["image-model-settings"];

const transportMessages: Record<ImageModelFailure, string> = {
  invalid_configuration: "当前图像模型配置无效。",
  cancelled: "生成已取消。",
  timeout: "图像模型响应超时。",
  network: "无法连接图像模型网关，请检查地址和网络。",
  http: "图像模型网关拒绝了请求。",
  response_limit: "响应超过大小上限。",
  invalid_response: "图像模型返回的格式无法识别。",
  blocked_url: "模型给出的图片地址不在允许范围内。",
  unsupported_image: "模型返回的内容不是图片。",
};

const phaseLabels: Record<ImageGenerationFailure["phase"], string> = {
  request: "生图请求",
  download: "图片下载",
  output: "图片检查",
};

/** 生图失败的说明在连接测试和图片生成记录中共用。 */
export function imageGenerationMessage(
  failure: ImageGenerationFailure,
): string {
  const status = failure.httpStatus ? ` HTTP ${failure.httpStatus}。` : "";
  return `${phaseLabels[failure.phase]}失败：${transportMessages[failure.reason]}${status}`;
}

export function imageModelTestMessage(result: ImageModelTestResult): string {
  if (result.status === "ready") {
    const { width, height, format, sizeBytes } = result.image;
    return `连接正常：${result.elapsedMs} 毫秒，生成 ${width}×${height} 的 ${format.toUpperCase()}（${sizeBytes} 字节）。`;
  }
  if (result.status === "failed") return imageGenerationMessage(result);
  return result.status === "unavailable"
    ? "尚未保存图像模型配置。"
    : "请重新读取已保存的模型配置。";
}
