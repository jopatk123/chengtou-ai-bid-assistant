import type { FinalChange, TrialFinding } from "@chengtou/contracts";
import { withProject } from "../../infra/db/project-transaction";
import { finalBasis } from "./final-repairs";
import type { TextModelSettingsStore } from "../../infra/config/text-model-settings";
import { withTextGeneration, textOutputLimit } from "../../infra/ai/glm-models";
import type { completeText } from "../../infra/ai/chat-completions";
import { containsLabeledSensitiveFields } from "./section-material-privacy";
import { finalReviewPrompt } from "../../../../../../packages/prompts/src/final-review";
import { fillProposal } from "./repair-proposals";
export async function trialReview(
  folder: string,
  key: string,
  id: string,
  revision: string,
  settings: Pick<TextModelSettingsStore, "select">,
  send: typeof completeText,
): Promise<TrialFinding> {
  const { plan, bodies } = withProject(folder, finalBasis);
  const item = plan.criteria.find((i) => i.id === id);
  if (plan.key !== key || !item) throw Error("评分依据已变化，请重新检查。");
  const sources = bodies.filter((b) => b.scores.includes(id));
  if (!sources.length)
    return {
      id,
      status: "missing",
      score: null,
      quote: "",
      gap: "没有可核对的已采用正文",
      changes: [],
    };
  const config = settings.select(revision);
  if (config.status !== "ready") throw Error("请核对模型设置。");
  const content = JSON.stringify({
    name: item.name,
    criterion: item.criterion,
    points: item.points,
    sections: sources.map((b, section) => ({
      section,
      title: b.title,
      lines: b.lines.flatMap((text, line) =>
        text.trim() ? [{ line, text }] : [],
      ),
    })),
  });
  if (
    containsLabeledSensitiveFields([content]) ||
    content.includes(config.model.apiKey) ||
    Buffer.byteLength(content) > 65536
  )
    throw Error("该项含敏感标注或超过材料限额，已跳过。");
  const ask = async (retry: boolean) => {
    const reply = await send(
      withTextGeneration(config.model),
      [
        {
          role: "system",
          content:
            finalReviewPrompt +
            (retry
              ? "上次引文与正文不符。请从 sections 的某一个 text 字段逐字复制连续原文，严禁引用 criterion。"
              : ""),
        },
        { role: "user", content },
      ],
      textOutputLimit,
    );
    if (
      !reply.ok ||
      reply.content.includes(config.model.apiKey) ||
      containsLabeledSensitiveFields([reply.content])
    )
      throw Error("未取得有效评审结果。");
    const r = JSON.parse(reply.content);
    if (
      !["covered", "partial", "missing", "unverified"].includes(r?.status) ||
      typeof r.quote !== "string" ||
      typeof r.gap !== "string" ||
      !Array.isArray(r.fixes)
    )
      throw Error("模型返回格式不正确。");
    return r;
  };
  const quoted = (q: string) =>
    q.trim().length > 0 &&
    sources.some((b) => b.lines.some((t) => t.includes(q.trim())));
  let r = await ask(false);
  if (typeof r.score === "number" && r.status !== "missing" && !quoted(r.quote))
    r = await ask(true);
  const quote = r.quote.trim();
  const valid = quoted(quote);
  const evidence =
    /证明材料|复印件|证书/u.test(item.criterion) ||
    sources.some((b) => b.lines.some((l) => l.includes("是否偏离及说明")));
  const status =
    evidence || (!valid && r.status !== "missing") ? "unverified" : r.status;
  const levels = [...item.criterion.matchAll(/得(\d+(?:\.\d+)?)分/gu)].map(
    (m) => Number(m[1]),
  );
  const score =
    status !== "unverified" &&
    typeof r.score === "number" &&
    (!levels.length || r.score === 0 || levels.includes(r.score)) &&
    r.score >= 0 &&
    r.score <= item.points &&
    (status !== "missing" || r.score === 0)
      ? r.score
      : null;
  const changes: FinalChange[] = [];
  for (const fix of r.fixes) {
    const b = sources[fix?.section];
    if (!b || !Number.isInteger(fix.section)) continue;
    const c = fillProposal(b, fix.line, fix.fill);
    if (
      c &&
      !changes.some((x) => x.chapterId === c.chapterId && x.line === c.line)
    )
      changes.push(c);
  }
  if (withProject(folder, (db) => finalBasis(db).plan.key) !== key)
    throw Error("正文已变化，请重新评审。");
  return {
    id,
    status,
    score,
    quote: valid ? quote : "",
    gap: r.gap || (!valid ? "引文未核实" : "请核对评分依据"),
    changes,
  };
}
