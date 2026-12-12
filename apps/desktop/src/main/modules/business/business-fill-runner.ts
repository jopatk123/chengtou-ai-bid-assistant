import { randomUUID } from "node:crypto";
import type {
  BusinessFillRun,
  RunBusinessFillRequest,
  RunBusinessFillResult,
} from "@chengtou/contracts";
import { completeText } from "../../infra/ai/chat-completions";
import type { TextModelSettingsStore } from "../../infra/config/text-model-settings";
import { withProject } from "../../infra/db/project-transaction";
import {
  applyBusinessFillValues,
  resolveBusinessAuthorities,
  readBusinessFill,
  readBusinessFillMaterial,
} from "./business-fill";
import {
  checkBusinessFillReply,
  prepareBusinessFillMaterial,
  type BusinessFillRequest,
} from "./business-fill-material";
import {
  finishBusinessFillRun,
  insertBusinessFillRun,
  interruptAbandonedBusinessFillRuns,
  listBusinessFillRuns,
  readBusinessFillRun,
  type BusinessFillRunFinish,
} from "./business-fill-runs";
import { readTemplateSummaryFromDatabase } from "../template/template-read";

const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/;
const revision = /^[a-f0-9]{64}$/;
const maxTokens = 4096;

type Received = Awaited<ReturnType<typeof completeText>>;

type BlockedReason =
  | "template_required"
  | "template_unconfirmed"
  | "field_required"
  | "material_limit";

function blockedResult(reason: BlockedReason): RunBusinessFillResult {
  if (reason === "material_limit") return { status: "request_limit" };
  return { status: reason };
}

function activeKey(folder: string, runId: string): string {
  return JSON.stringify([folder, runId]);
}

/**
 * 商务回填（M2-02）：先按权威数据幂等取值，再对剩下的 AI 字段做一次结构化调用。
 * 模型只建议值；报价、身份、签署日期与签章位不替用户确认。
 */
export class BusinessFillRunner {
  private readonly workerId = randomUUID();
  private readonly active = new Map<string, AbortController>();

  constructor(
    private readonly settings: Pick<TextModelSettingsStore, "select">,
    private readonly send: typeof completeText = completeText,
  ) {}

  read(folder: string) {
    return readBusinessFill(folder);
  }

  material(folder: string) {
    return readBusinessFillMaterial(folder);
  }

  list(folder: string): BusinessFillRun[] {
    return withProject(folder, listBusinessFillRuns);
  }

  cancel(folder: string, runId: string): boolean {
    if (typeof runId !== "string" || !uuid.test(runId)) return false;
    const controller = this.active.get(activeKey(folder, runId));
    controller?.abort();
    return Boolean(controller);
  }

  async run(
    folder: string,
    request: RunBusinessFillRequest,
  ): Promise<RunBusinessFillResult> {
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
    const { runId, reviewKey, settingsRevision } = request;

    // 权威取值独立成一个事务：之后准备 AI 材料时能读到已提交的值。
    const gated = withProject(folder, (db) => {
      interruptAbandonedBusinessFillRuns(db, this.workerId, Date.now());
      const summary = readTemplateSummaryFromDatabase(db);
      if (!summary) return { status: "template_required" } as const;
      if (summary.status !== "confirmed")
        return { status: "template_unconfirmed" } as const;
      resolveBusinessAuthorities(folder, db);
      return null;
    });
    if (gated) return gated;

    const prepared = withProject(folder, (db) => {
      const now = Date.now();
      const existing = readBusinessFillRun(db, runId);
      if (existing) return { status: "stored", run: existing } as const;
      const summary = readTemplateSummaryFromDatabase(db);
      const material = prepareBusinessFillMaterial(folder);
      if (material.status !== "ready") return blockedResult(material.reason);
      if (material.reviewKey !== reviewKey)
        return { status: "input_changed" } as const;
      if (!summary) return { status: "template_required" } as const;
      const selected = this.settings.select(settingsRevision);
      if (selected.status !== "ready") return selected;
      if (
        material.messages.some(({ content }) =>
          content.includes(selected.model.apiKey),
        )
      )
        return { status: "request_limit" } as const;
      const started = insertBusinessFillRun(db, {
        id: runId,
        templateId: summary.id,
        reviewKey,
        workerId: this.workerId,
        workerPid: process.pid,
        expiresAt: now + selected.model.timeoutMs + 10_000,
        startedAt: new Date(now).toISOString(),
        model: selected.model.model,
        requestJson: material.materialJson,
      });
      if (!started) return { status: "already_running" } as const;
      return { status: "ready", model: selected.model, material } as const;
    });
    if (prepared.status !== "ready") return prepared;

    const { model, material } = prepared;
    const key = activeKey(folder, runId);
    const controller = new AbortController();
    this.active.set(key, controller);
    try {
      const received = await this.send(
        model,
        material.messages,
        maxTokens,
        controller.signal,
      );
      return withProject(folder, (db) => {
        const response: Received =
          controller.signal.aborted && received.ok
            ? {
                ok: false,
                reason: "cancelled",
                elapsedMs: received.elapsedMs,
                usage: received.usage,
              }
            : received;
        const finish = finishResponse(folder, material, model.apiKey, response);
        const applied =
          finish.status === "completed" && finish.values
            ? applyBusinessFillValues(
                db,
                folder,
                finish.values,
                material.fieldIds,
              )
            : undefined;
        finishBusinessFillRun(db, runId, this.workerId, {
          ...finish,
          ...(applied !== undefined && { applied }),
        });
        const run = readBusinessFillRun(db, runId);
        if (!run) throw new Error("模型调用记录已丢失。");
        return { status: "stored", run };
      });
    } finally {
      this.active.delete(key);
    }
  }
}

function finishResponse(
  folder: string,
  material: BusinessFillRequest,
  apiKey: string,
  reply: Received,
): BusinessFillRunFinish {
  const timing = {
    finishedAt: new Date().toISOString(),
    elapsedMs: reply.elapsedMs,
    usage: reply.usage,
  };
  if (!reply.ok)
    return {
      ...timing,
      status: reply.reason === "cancelled" ? "cancelled" : "failed",
      failure: {
        phase: "transport",
        reason: reply.reason,
        httpStatus: reply.httpStatus,
      },
    };
  if (reply.content.includes(apiKey))
    return {
      ...timing,
      status: "failed",
      failure: { phase: "output", reason: "credential_echo" },
    };
  // 依据在请求期间变化时，结论不再适用。
  const current = prepareBusinessFillMaterial(folder);
  if (current.status !== "ready" || current.reviewKey !== material.reviewKey)
    return { ...timing, status: "input_changed", responseText: reply.content };
  const checked = checkBusinessFillReply(reply.content, material.fieldIds);
  if (checked.status !== "ready")
    return {
      ...timing,
      status: "failed",
      responseText: reply.content,
      failure: { phase: "output", reason: checked.reason },
    };
  return {
    ...timing,
    status: "completed",
    responseText: reply.content,
    values: checked.values,
  };
}
