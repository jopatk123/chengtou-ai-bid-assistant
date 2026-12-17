import { reconcileFindings, undoAddition } from "./reconcile";
import { startTextPreview } from "../../infra/ai/live-models";
import { findingIdentity } from "./evidence";
import type { DatabaseSync } from "node:sqlite";
import {
  findingGroups,
  type TenderFinding,
  type TenderReport,
  type ReviewFinding,
  type TechnicalScores,
  type WorkingCopy,
} from "@chengtou/contracts";
import { appendFinding, lockedVersion } from "../../analysis-results";
import { withProject } from "../../infra/db/project-transaction";
import type { TextModelSettingsStore } from "../../infra/config/text-model-settings";
import { completeText } from "../../infra/ai/chat-completions";
import { analyze, type Checkpoint } from "./agent";

function copyAt(db: DatabaseSync, scope: number): WorkingCopy {
  if (!scope || lockedVersion(db) !== scope)
    throw new Error("投标范围已变化，请重新核对。");
  return JSON.parse(
    String(
      db
        .prepare("SELECT payload_json FROM scope_version WHERE version=?")
        .get(scope)?.payload_json,
    ),
  );
}
function read(db: DatabaseSync, scope: number): TenderReport | null {
  const row = db
    .prepare("SELECT report_json FROM tender_report WHERE scope_version=?")
    .get(scope);
  return row ? JSON.parse(String(row.report_json)) : null;
}
function save(db: DatabaseSync, report: TenderReport) {
  db.prepare(
    "INSERT INTO tender_report VALUES (?,?) ON CONFLICT(scope_version) DO UPDATE SET report_json=excluded.report_json",
  ).run(report.scope, JSON.stringify(report));
  db.prepare("UPDATE project SET updated_at=?").run(new Date().toISOString());
}
function adopt(db: DatabaseSync, request: ReviewFinding, f: TenderFinding) {
  const key = findingGroups[f.group];
  if (!key) throw new Error("该项只用于响应清单。");
  const copy = copyAt(db, request.scope);
  const file = copy.files.find(
    (file) => file.id === f.fileId && file.generation === f.generation,
  );
  const block = file?.blocks.find((b) => b.ordinal === f.ordinal);
  if (
    !file ||
    !block ||
    !(f.row ? block.rows?.[f.row - 1]?.join(" | ") : block.text)?.includes(
      f.quote,
    )
  )
    throw new Error("无法核对原文。");
  const source = {
    fileId: f.fileId,
    generation: f.generation,
    ordinal: f.ordinal,
    block,
    label: f.location,
    row: f.row,
  };
  appendFinding(db, key, request.scope, request.resultVersion, (current) => {
    if (key === "techRequirements") {
      const scores: TechnicalScores = (current as TechnicalScores | null) ?? {
        items: [],
        rules: [],
        sources: {},
      };
      const sourceKey = [file.id, file.generation, block.ordinal].join(":");
      if (
        !f.points ||
        !f.row ||
        scores.items.some(
          (item) =>
            (item.sourceKey === sourceKey && item.row === f.row) ||
            item.name === f.label,
        )
      )
        throw new Error("该行或同名评分项已存在，请在技术评分中核对。");
      scores.sources[sourceKey] ??= {
        ...source,
        label: file.name + " · 块 " + block.ordinal,
      };
      scores.items.push({
        id: sourceKey + ":" + f.row,
        sourceKey,
        row: f.row,
        name: f.label,
        criterion: f.quote,
        points: f.points,
      });
      return { ...scores, userEdited: true };
    }
    const fields = Array.isArray(current) ? current : [];
    const passage =
      key === "projectOverview" || key === "responseFileRequirements";
    if (
      fields.some((field) =>
        passage
          ? field.text === f.quote
          : field.value === f.quote && field.label === f.label,
      )
    )
      throw new Error("当前结果已包含这条原文，可直接标记已核对。");
    return {
      editedFields: [
        ...fields,
        passage
          ? { text: f.quote, source }
          : { label: f.label, value: f.quote, source },
      ],
    };
  });
}
export class TenderAgent {
  private checkpoints = new Map<
    string,
    { scope: number; revision: string; answers: Checkpoint }
  >();
  private active = new Map<
    string,
    { controller: AbortController; progress: string; scope: number }
  >();
  constructor(
    private settings: Pick<TextModelSettingsStore, "select">,
    private send = completeText,
  ) {}
  state(folder: string, scope: number) {
    return withProject(folder, (db) => {
      const report =
        scope && lockedVersion(db) === scope ? read(db, scope) : null;
      if (report) reconcileFindings(db, report);
      return { report, progress: this.active.get(folder)?.progress ?? null };
    });
  }
  cancel(folder: string, scope: number) {
    const active = this.active.get(folder);
    if (active?.scope === scope) active.controller.abort();
  }
  async run(folder: string, scope: number, revision: string) {
    if (this.active.has(folder))
      throw new Error("当前项目已有智能解析在运行。");
    const selected = this.settings.select(revision);
    if (selected.status !== "ready") throw new Error("请核对文本模型设置。");
    const copy = withProject(folder, (db) => copyAt(db, scope));
    const active = {
      controller: new AbortController(),
      progress: "正在准备材料",
      scope,
    };
    const saved = this.checkpoints.get(folder);
    const answers: Checkpoint =
      saved?.scope === scope && saved.revision === revision
        ? saved.answers
        : new Map();
    this.checkpoints.set(folder, { scope, revision, answers });
    this.active.set(folder, active);
    const preview = startTextPreview("智能解析", selected.model, this.send);
    const tender = (preview.task.tender = {
      progress: active.progress,
      calls: 0,
      verified: 0,
    });
    try {
      const report = await analyze(
        copy,
        scope,
        selected.model,
        active.controller.signal,
        preview.send,
        (message) => {
          tender.progress = active.progress = message;
          if (
            this.settings.select(revision).status !== "ready" ||
            withProject(folder, lockedVersion) !== scope
          )
            throw new Error("范围或模型配置已变化，已停止解析。");
        },
        answers,
        tender,
      );
      active.controller.signal.throwIfAborted();
      withProject(folder, (db) => {
        if (
          lockedVersion(db) !== scope ||
          this.settings.select(revision).status !== "ready"
        )
          throw new Error("范围或模型配置已变化，结果未保存。");
        const previous = read(db, scope);
        const decisions = new Map(
          previous?.findings
            .filter(
              (f) =>
                (f.status !== "待核对" && f.automatic !== "已匹配") ||
                f.keepPending,
            )
            .map((f) => [findingIdentity(f), f]),
        );
        for (const f of report.findings) {
          const old = decisions.get(findingIdentity(f));
          if (old) {
            if (old.status === "已采纳" || old.action === f.action)
              f.status = old.status;
            f.automatic = old.automatic;
            f.keepPending = old.keepPending;
            decisions.delete(findingIdentity(f));
          }
        }
        // 重新分析没有复现的人工处理记录也保留。
        report.findings.push(...decisions.values());
        reconcileFindings(db, report, copy);
        save(db, report);
      });
      this.checkpoints.delete(folder);
    } catch (error) {
      if (active.controller.signal.aborted)
        throw new Error("已停止智能解析，保留上次结果。", { cause: error });
      throw error;
    } finally {
      preview.finish();
      this.active.delete(folder);
    }
  }
  review(folder: string, request: ReviewFinding) {
    withProject(folder, (db) => {
      const report = read(db, request.scope);
      const f = report?.findings[request.index];
      if (
        !report ||
        report.id !== request.reportId ||
        lockedVersion(db) !== request.scope ||
        !Number.isSafeInteger(request.index) ||
        !f ||
        !["已采纳", "已核对", "不适用", "待核对", "撤销补入"].includes(
          request.status,
        )
      )
        throw new Error("清单已变化，请刷新后核对。");
      if (request.status === "撤销补入") {
        undoAddition(db, request, f);
        f.status = "待核对";
      } else {
        if (request.status === "已采纳") adopt(db, request, f);
        f.status = request.status;
      }
      delete f.automatic;
      f.keepPending = f.status === "待核对";
      save(db, report);
    });
  }
}
