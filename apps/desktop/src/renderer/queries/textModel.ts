import type { TextModelFailure } from "@chengtou/contracts";

export const textModelSettingsKey = ["text-model-settings"];

export function sectionModelRunKey(projectId: string, chapterId: string) {
  return ["section-model-run", projectId, chapterId];
}

export const modelTransportMessages: Record<TextModelFailure, string> = {
  invalid_configuration: "当前模型配置无效。",
  cancelled: "连接测试已取消。",
  timeout: "模型响应超时。",
  network: "无法连接模型网关，请检查地址和网络。",
  http: "模型网关拒绝了请求。",
  response_limit: "模型响应超过大小上限。",
  invalid_response: "模型返回的格式与当前设置不符。",
  incomplete: "模型未完整返回测试结果。",
};
