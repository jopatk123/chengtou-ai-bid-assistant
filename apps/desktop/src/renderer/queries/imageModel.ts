import {
  imageGenerationMessage,
  type ImageModelTestResult,
} from "@chengtou/contracts";

export const imageModelSettingsKey = ["image-model-settings"];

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
