import type {
  TextModelPreferences,
  TextModelTestResult,
} from "@chengtou/contracts";
import {
  completeText,
  textOutputLimit,
  type TextModel,
} from "../ai/chat-completions";
import { withTextGeneration } from "../ai/glm-models";
import { parseTextModel } from "./model-config-validation";
import { ModelSettingsStore } from "./model-settings-store";

/** 连接测试由本模块发出，结果只有就绪和失败两种。 */
type TextModelProbe = Extract<
  TextModelTestResult,
  { status: "ready" | "failed" }
>;

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function preferences(model: TextModel): TextModelPreferences {
  const { baseUrl, model: name, jsonMode, timeoutMs } = model;
  return { baseUrl, model: name, jsonMode, timeoutMs };
}

/** 发送固定短句，不接触项目材料（FR-SET-03）。 */
async function probe(
  model: TextModel,
  send: typeof completeText,
): Promise<TextModelProbe> {
  const content = model.jsonMode
    ? '只返回一个 JSON 对象：{"status":"ok"}。'
    : "只回复 OK。";
  const result = await send(
    withTextGeneration(model),
    [{ role: "user", content }],
    textOutputLimit,
  );
  const { elapsedMs } = result;
  if (!result.ok)
    return {
      status: "failed",
      elapsedMs,
      reason: result.reason,
      ...(result.httpStatus !== undefined && { httpStatus: result.httpStatus }),
    };
  if (model.jsonMode) {
    try {
      const value: unknown = JSON.parse(result.content);
      if (!object(value) || value.status !== "ok")
        return { status: "failed", elapsedMs, reason: "invalid_response" };
    } catch {
      return { status: "failed", elapsedMs, reason: "invalid_response" };
    }
  } else if (result.content.trim().toUpperCase() !== "OK") {
    return { status: "failed", elapsedMs, reason: "invalid_response" };
  }
  return { status: "ready", elapsedMs };
}

/** 文本模型配置：`user_config.json` 的 `textModel` 段。 */
export class TextModelSettingsStore extends ModelSettingsStore<
  TextModel,
  TextModelPreferences,
  TextModelProbe
> {
  constructor(folder: string, send = completeText) {
    super(folder, "textModel", parseTextModel, preferences, (model) =>
      probe(model, send),
    );
  }
}
