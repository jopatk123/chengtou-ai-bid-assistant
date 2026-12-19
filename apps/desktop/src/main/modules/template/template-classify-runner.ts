import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  RunTemplateClassifyRequest,
  RunTemplateClassifyResult,
  TemplateClassifyRun,
  TemplateClassifyState,
} from "@chengtou/contracts";
import { completeText, textOutputLimit } from "../../infra/ai/chat-completions";
import { withTextGeneration } from "../../infra/ai/glm-models";
import type { TextModelSettingsStore } from "../../infra/config/text-model-settings";
import { withProject } from "../../infra/db/project-transaction";
import { PROJECT_SCHEMA_VERSION } from "../../project-schema";
import { writeFieldsSidecar } from "./template-field-sidecar";
import { applyClassifySuggestions } from "./template-classify-apply";
import {
  classifyBatches,
  buildMessages,
  checkClassifyReply,
  prepareClassifyMaterial,
  type ClassifyRequest,
} from "./template-classify-material";
import {
  finishClassifyRun,
  insertClassifyRun,
  interruptAbandonedClassifyRuns,
  latestClassifyRun,
  listClassifyRuns,
  latestCompletedClassifyRun,
  readClassifyRun,
  type ClassifyRunFinish,
} from "./template-classify-runs";
import { readTemplateSummaryFromDatabase } from "./template-read";

const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/;
const revision = /^[a-f0-9]{64}$/;

type Received = Awaited<ReturnType<typeof completeText>> & {
  batchError?: string;
};

function blockedResult(
  reason: "template_required" | "field_required" | "material_limit",
): RunTemplateClassifyResult {
  if (reason === "material_limit") return { status: "request_limit" };
  return { status: reason };
}

function activeKey(folder: string, runId: string): string {
  return JSON.stringify([folder, runId]);
}

function stateFromDatabase(
  db: DatabaseSync,
  folder: string,
): TemplateClassifyState {
  const prepared = prepareClassifyMaterial(
    readTemplateSummaryFromDatabase(db),
    folder,
  );
  const reviewKey = prepared.status === "ready" ? prepared.reviewKey : null;
  const completed = latestCompletedClassifyRun(db);
  const current = !!reviewKey && completed?.reviewKey === reviewKey;
  return {
    reviewKey,
    suggestions: !completed ? "none" : current ? "current" : "stale",
    latest: latestClassifyRun(db),
    ...(current &&
      completed && {
        reviewedAt: completed.finishedAt,
        model: completed.model,
      }),
  };
}

/**
 * 字段分类（M2-01-03）：分批结构化调用，模型只给「怎么填」的建议，
 * 建议通过枚举与 id 校验后才写回字段定义；不合格整批作废。
 */
export class TemplateClassifyRunner {
  private readonly workerId = randomUUID();
  private readonly active = new Map<string, AbortController>();

  constructor(
    private readonly settings: Pick<TextModelSettingsStore, "select">,
    private readonly send: typeof completeText = completeText,
  ) {}

  read(folder: string): TemplateClassifyState {
    return withProject(folder, (db) => {
      interruptAbandonedClassifyRuns(db, this.workerId, Date.now());
      return stateFromDatabase(db, folder);
    });
  }

  /** 任务中心与模式切换共用：只读列出运行记录，不在这里改数据。 */
  list(folder: string): TemplateClassifyRun[] {
    return withProject(folder, listClassifyRuns);
  }

  /** 材料预览：不写库，供界面在发送前展示将发给模型的字段。 */
  material(folder: string) {
    const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
    try {
      db.exec("BEGIN");
      const version = db.prepare("PRAGMA user_version").get()?.user_version;
      if (typeof version !== "number" || version > PROJECT_SCHEMA_VERSION)
        return {
          status: "blocked" as const,
          reason: "template_required" as const,
        };
      const prepared = prepareClassifyMaterial(
        readTemplateSummaryFromDatabase(db),
        folder,
      );
      if (prepared.status !== "ready") return prepared;
      const { reviewKey, materialBytes, data } = prepared;
      return { status: "ready" as const, reviewKey, materialBytes, data };
    } finally {
      db.close();
    }
  }

  cancel(folder: string, runId: string): boolean {
    if (typeof runId !== "string" || !uuid.test(runId)) return false;
    const controller = this.active.get(activeKey(folder, runId));
    controller?.abort();
    return Boolean(controller);
  }

  async run(
    folder: string,
    request: RunTemplateClassifyRequest,
  ): Promise<RunTemplateClassifyResult> {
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

    const prepared = withProject(folder, (db) => {
      const now = Date.now();
      interruptAbandonedClassifyRuns(db, this.workerId, now);
      const existing = readClassifyRun(db, runId);
      if (existing) return { status: "stored", run: existing } as const;
      const summary = readTemplateSummaryFromDatabase(db);
      if (summary?.status === "confirmed")
        return { status: "input_changed" } as const;
      const material = prepareClassifyMaterial(summary, folder);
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
      const started = insertClassifyRun(db, {
        id: runId,
        templateId: summary.id,
        reviewKey,
        workerId: this.workerId,
        workerPid: process.pid,
        expiresAt:
          now +
          selected.model.timeoutMs * classifyBatches(material.data).length +
          10_000,
        startedAt: new Date(now).toISOString(),
        model: selected.model.model,
        requestJson: material.materialJson,
      });
      if (!started) return { status: "already_running" } as const;
      return {
        status: "ready",
        model: selected.model,
        material: {
          ...material,
          templateId: summary.id,
          versions: new Map(
            summary.fields.map((field) => [field.id, field.version]),
          ),
        },
      } as const;
    });
    if (prepared.status !== "ready") return prepared;

    const { model, material } = prepared;
    const key = activeKey(folder, runId);
    const controller = new AbortController();
    this.active.set(key, controller);
    try {
      const received = await sendBatches(
        material,
        controller.signal,
        model.apiKey,
        (messages) =>
          this.send(
            withTextGeneration(model),
            messages,
            textOutputLimit,
            controller.signal,
          ),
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
        const finish = finishResponse(
          folder,
          db,
          material,
          model.apiKey,
          response,
        );
        // 先写回字段，再把运行记成完成：写回失败时整笔回滚，不留半套建议。
        const applied =
          finish.status === "completed" && finish.suggestions
            ? applyClassifySuggestions(
                db,
                finish.suggestions,
                finish.finishedAt,
                material.templateId,
                material.data.fields,
              )
            : undefined;
        if (applied) {
          writeFieldsSidecar(db, folder, material.templateId);
          // 为无标签空位补名后，以写回后的材料判断建议是否仍适用。
          const updated = prepareClassifyMaterial(
            readTemplateSummaryFromDatabase(db),
            folder,
          );
          if (updated.status === "ready" && updated.reviewKey !== reviewKey)
            db.prepare(
              "UPDATE template_classify_run SET review_key=? WHERE id=?",
            ).run(updated.reviewKey, runId);
        }
        finishClassifyRun(db, runId, this.workerId, {
          ...finish,
          ...(applied !== undefined && { applied }),
        });
        const run = readClassifyRun(db, runId);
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
  db: DatabaseSync,
  material: ClassifyRequest & {
    templateId: string;
    versions: Map<string, number>;
  },
  apiKey: string,
  reply: Received,
): ClassifyRunFinish {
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
  const summary = readTemplateSummaryFromDatabase(db);
  const current = prepareClassifyMaterial(summary, folder);
  if (
    summary?.id !== material.templateId ||
    summary.status === "confirmed" ||
    summary?.fields.some(
      (field) => material.versions.get(field.id) !== field.version,
    ) ||
    current.status !== "ready" ||
    current.reviewKey !== material.reviewKey
  )
    return { ...timing, status: "input_changed", responseText: reply.content };

  const checked = reply.batchError
    ? { status: "invalid" as const, reason: reply.batchError }
    : checkClassifyReply(reply.content, material.fieldIds);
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
    suggestions: checked.suggestions,
  };
}

async function sendBatches(
  material: ClassifyRequest,
  signal: AbortSignal,
  apiKey: string,
  send: (messages: ClassifyRequest["messages"]) => Promise<Received>,
): Promise<Received> {
  const batches = classifyBatches(material.data);
  if (batches.length === 1) return send(material.messages);
  const fields: unknown[] = [];
  let elapsedMs = 0;
  const usage = { inputTokens: 0, outputTokens: 0 };
  for (const batch of batches) {
    if (signal.aborted)
      return { ok: false, reason: "cancelled", elapsedMs, usage };
    // 短编号降低复制长 UUID 的错误率。保留探测项前缀，校验后还原持久编号。
    const aliases = new Map<string, string>();
    const input = batch.fields.map((field, i) => {
      const id = (field.id.startsWith("probe:") ? "probe:" : "F") + (i + 1);
      aliases.set(id, field.id);
      return { ...field, id };
    });
    const reply = await send(
      buildMessages({
        materialJson: JSON.stringify({ ...batch, fields: input }),
      }),
    );
    elapsedMs += reply.elapsedMs;
    usage.inputTokens += reply.usage?.inputTokens ?? 0;
    usage.outputTokens += reply.usage?.outputTokens ?? 0;
    if (!reply.ok || reply.content.includes(apiKey))
      return { ...reply, elapsedMs, usage };
    const checked = checkClassifyReply(reply.content, new Set(aliases.keys()));
    if (checked.status !== "ready")
      return {
        ...reply,
        batchError: checked.reason,
        elapsedMs,
        usage,
      };
    for (const item of JSON.parse(reply.content).fields)
      fields.push({ ...item, id: aliases.get(item.id) });
  }
  return { ok: true, content: JSON.stringify({ fields }), elapsedMs, usage };
}
