import type {
  RunRuleTableDraftRequest,
  RunRuleTableDraftResult,
} from "@chengtou/contracts";
import {
  buildMessages,
  promptId,
} from "../../../../../../packages/prompts/src/ruleTable.draft/v1";
import { completeText, textOutputLimit } from "../../infra/ai/chat-completions";
import { withTextGeneration } from "../../infra/ai/glm-models";
import type { TextModelSettingsStore } from "../../infra/config/text-model-settings";
import { withProject } from "../../infra/db/project-transaction";
import {
  applyRuleTableDraftReply,
  readRuleTableDraftMaterial,
} from "./business-rule-tables";

const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/;
const revision = /^[a-f0-9]{64}$/;

/**
 * 规则表叙述格 AI 起草：发前材料确认 → 一次结构化调用 → 整批校验写回。
 */
export class RuleTableDraftRunner {
  private readonly active = new Map<string, AbortController>();

  constructor(
    private readonly settings: Pick<TextModelSettingsStore, "select">,
    private readonly send: typeof completeText = completeText,
  ) {}

  cancel(folder: string, runId: string): boolean {
    const controller = this.active.get(`${folder}:${runId}`);
    controller?.abort();
    return Boolean(controller);
  }

  async run(
    folder: string,
    request: RunRuleTableDraftRequest,
  ): Promise<RunRuleTableDraftResult> {
    if (
      !request ||
      typeof request.runId !== "string" ||
      !uuid.test(request.runId) ||
      typeof request.reviewKey !== "string" ||
      !revision.test(request.reviewKey) ||
      typeof request.settingsRevision !== "string" ||
      !revision.test(request.settingsRevision)
    )
      return { status: "invalid_request" };

    let material;
    try {
      material = readRuleTableDraftMaterial(folder);
    } catch (cause) {
      return {
        status: "outline_required",
        message:
          cause instanceof Error ? cause.message : "无法读取规则表材料。",
      };
    }
    if (material.reviewKey !== request.reviewKey) return { status: "stale" };
    if (!material.material.cells.length) return { status: "nothing_to_fill" };

    const selected = this.settings.select(request.settingsRevision);
    if (selected.status !== "ready") return { status: "settings_required" };

    const controller = new AbortController();
    this.active.set(`${folder}:${request.runId}`, controller);
    try {
      void promptId;
      const received = await this.send(
        withTextGeneration(selected.model),
        [...buildMessages(material)],
        textOutputLimit,
        controller.signal,
      );
      if (controller.signal.aborted) return { status: "cancelled" };
      if (!received.ok) {
        if (received.reason === "cancelled") return { status: "cancelled" };
        return {
          status: "failed",
          message: `模型调用失败（${received.reason}）`,
        };
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(received.content);
      } catch {
        return { status: "failed", message: "模型回复不是合法 JSON。" };
      }
      const applied = withProject(folder, (db) =>
        applyRuleTableDraftReply(db, request.reviewKey, parsed),
      );
      return { status: "completed", applied };
    } catch (cause) {
      if (controller.signal.aborted) return { status: "cancelled" };
      return {
        status: "failed",
        message: cause instanceof Error ? cause.message : "规则表起草失败。",
      };
    } finally {
      this.active.delete(`${folder}:${request.runId}`);
    }
  }
}
