import { tenderTimeoutMs } from "@chengtou/contracts";
import { textReasoningEffort, type TextModel } from "./chat-completions";

export { textOutputLimit, textReasoningEffort } from "./chat-completions";

/** glm-5.3-flashx 初读分段更短，避免单段思考过长。 */
export function isGlm53FlashX(name: string) {
  return /^glm-5\.3-flashx$/i.test(name.trim());
}

/** 只调整本次调用：GLM-5 至少 180 秒，思考用最低档。 */
export function withTextGeneration(model: TextModel): TextModel {
  return {
    ...model,
    timeoutMs: tenderTimeoutMs(model),
    reasoningEffort: textReasoningEffort,
  };
}
