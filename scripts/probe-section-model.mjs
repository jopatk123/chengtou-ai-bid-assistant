import process from "node:process";
import {
  completeText,
  textOutputLimit,
} from "../apps/desktop/src/main/infra/ai/chat-completions.ts";
import { withTextGeneration } from "../apps/desktop/src/main/infra/ai/glm-models.ts";
import {
  buildMessages,
  checkReply,
  promptId,
} from "../packages/prompts/src/writing.section/v1.ts";

const { BID_MODEL_URL, BID_MODEL_KEY, BID_MODEL_NAME } = process.env;
if (!BID_MODEL_URL || !BID_MODEL_KEY || !BID_MODEL_NAME) {
  process.stderr.write(
    "请设置 BID_MODEL_URL、BID_MODEL_KEY 和 BID_MODEL_NAME。\n",
  );
  process.exit(1);
}

const model = {
  baseUrl: BID_MODEL_URL,
  apiKey: BID_MODEL_KEY,
  model: BID_MODEL_NAME,
  jsonMode: true,
  timeoutMs: 45_000,
};
const material = {
  chapterTitle: "道路照明巡检安排",
  plan: { focus: "说明巡检记录与异常复核", targetWords: 180 },
  facts: [{ label: "服务期限", value: "十二个月" }],
  excerpts: [
    { id: "source-1", text: "服务期限为十二个月。" },
    { id: "source-2", text: "评分标准：描述巡检记录和异常复核安排。" },
  ],
};

const reply = await completeText(
  withTextGeneration(model),
  buildMessages({ materialJson: JSON.stringify(material) }),
  textOutputLimit,
);
let result;
if (!reply.ok) {
  result = reply;
} else {
  let value;
  try {
    value = JSON.parse(reply.content);
  } catch {
    value = undefined;
  }
  const checked = checkReply(
    value,
    material.excerpts.map(({ id }) => id),
  );
  result = {
    ok: checked.ok,
    reason: checked.ok ? undefined : checked.reason,
    citations: checked.ok ? checked.reply.citationIds : undefined,
    elapsedMs: reply.elapsedMs,
    usage: reply.usage,
  };
}
process.stdout.write(JSON.stringify({ promptId, ...result }, null, 2) + "\n");
if (!result.ok) process.exitCode = 1;
