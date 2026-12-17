import type { SectionAssistRequest } from "@chengtou/contracts";
import {
  assistPrompt,
  checkAssistReply,
} from "../../../../../../packages/prompts/src/writing.assist/v1";
import { readSectionDraft } from "../../section-draft";
import {
  readSectionModelMaterial,
  maxSectionMaterialBytes,
} from "./section-model-material";
import { containsLabeledSensitiveFields } from "./section-material-privacy";
import { withTextGeneration, textOutputLimit } from "../../infra/ai/glm-models";
import type { completeText } from "../../infra/ai/chat-completions";
import type { TextModelSettingsStore } from "../../infra/config/text-model-settings";

export async function assistSection(
  folder: string,
  chapterId: string,
  request: SectionAssistRequest,
  settings: Pick<TextModelSettingsStore, "select">,
  send: typeof completeText,
) {
  const { mode, bodyId, reviewKey, settingsRevision } = request;
  const material = readSectionModelMaterial(folder, chapterId);
  const draft = readSectionDraft(folder, chapterId);
  const body = draft.adopted?.body;
  if (
    !body ||
    body.id !== bodyId ||
    draft.adoptedNeedsReview ||
    material.status !== "ready" ||
    material.reviewKey !== reviewKey ||
    material.data.responseColumns
  )
    throw new Error("正文或写作依据已变化，或本节为逐行响应表。请重新核对。");
  const selected = settings.select(settingsRevision);
  if (selected.status !== "ready")
    throw new Error("模型设置已变化，请重新打开编辑器。");
  let text = body.markdown ?? body.paragraphs.join("\n\n");
  const criteria = material.data.criteria.map(({ name, criterion }) => ({
    name,
    criterion,
  }));
  let instruction = "";
  if (request.mode === "rewrite") {
    const { start, end } = request;
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end > text.length ||
      start >= end ||
      typeof request.instruction !== "string" ||
      !request.instruction.trim() ||
      request.instruction.length > 500
    )
      throw new Error("请选择正文并填写修改要求。");
    text = text.slice(start, end);
    instruction = request.instruction;
  } else if (mode !== "review" || !criteria.length)
    throw new Error("本节没有关联评分。");
  const content = JSON.stringify(
    mode === "review"
      ? { text, criteria }
      : { text, instruction, format: body.markdown ? "Markdown" : "纯文本" },
  );
  const key = selected.model.apiKey;
  if (
    Buffer.byteLength(content) > maxSectionMaterialBytes ||
    containsLabeledSensitiveFields([text, instruction]) ||
    content.includes(key)
  )
    throw new Error("材料超出限额或包含敏感标注，请核对后重试。");
  const reply = await send(
    withTextGeneration(selected.model),
    [
      { role: "system", content: assistPrompt(mode) },
      { role: "user", content },
    ],
    textOutputLimit,
  );
  if (!reply.ok || reply.content.includes(key))
    throw new Error("未能取得有效的审稿结果，请重试。");
  return checkAssistReply(reply.content, text, criteria.length, mode);
}
