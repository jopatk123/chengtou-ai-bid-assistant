import type {
  DeviationRow,
  RuleTable,
  ScoreIndexRow,
} from "@chengtou/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ListTree, RefreshCw, Sparkles } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { DataTable, type Column } from "../../../../components/DataTable";
import { Dialog } from "../../../../components/Dialog";
import { Field, Input } from "../../../../components/Input";
import { ruleTablesOptions } from "../../../../queries/ruleTables";
import { textModelSettingsKey } from "../../../../queries/textModel";
import {
  ruleTablesActionUnavailable,
  ruleTablesDescription,
  ruleTablesEmptyHint,
} from "./rule-table-availability";

type Props = {
  projectId: string;
  demo: boolean;
  onChanged: () => Promise<unknown> | void;
};

function tableLabel(key: RuleTable["tableKey"]) {
  return key === "score_index" ? "评分索引表" : "偏离表";
}

function statusLabel(table: RuleTable) {
  if (table.needsReview || table.status === "stale") return "待复核";
  if (table.status === "confirmed") return "已确认";
  return "草稿";
}

/** 规则表（M2-03-03）：程序建行，AI 补叙述格，人工核对确认。 */
export function RuleTablesPanel({ projectId, demo, onChanged }: Props) {
  const client = useQueryClient();
  const options = ruleTablesOptions(projectId);
  const state = useQuery(options);
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
    refetchOnMount: "always",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [edit, setEdit] = useState<{
    tableId: string;
    rowId: string;
    column: string;
    value: string;
    title: string;
  } | null>(null);
  const [draftPreview, setDraftPreview] = useState<{
    reviewKey: string;
    bytes: number;
    materialJson: string;
    cells: number;
  } | null>(null);
  const config = settings.data?.status === "ready" ? settings.data : undefined;
  const data = state.data;
  const unavailable = ruleTablesActionUnavailable(demo, data);

  const refresh = async () => {
    await client.invalidateQueries({ queryKey: options.queryKey });
    await onChanged();
  };

  async function act(call: () => Promise<unknown>, close?: () => void) {
    setBusy(true);
    setError("");
    try {
      await call();
      await refresh();
      close?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "操作失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  const failure = error || state.error?.message;
  const alert = failure && (
    <div role="alert" className="text-sm text-failed-fg">
      {failure}
    </div>
  );

  function scoreColumns(table: RuleTable): Column<ScoreIndexRow>[] {
    return [
      {
        key: "scoreName",
        header: "评分项",
        width: "w-40",
        render: (row) => row.scoreName,
      },
      {
        key: "points",
        header: "分值",
        width: "w-16",
        render: (row) => String(row.points),
      },
      {
        key: "chapterTitle",
        header: "对应章节",
        render: (row) => row.chapterTitle ?? "—",
      },
      {
        key: "page",
        header: "页码",
        width: "w-24",
        render: (row) => (row.page ? "域：待更新" : "—"),
      },
      {
        key: "summary",
        header: "响应位置",
        render: (row) => (
          <button
            type="button"
            className="text-left text-sm text-accent underline-offset-2 hover:underline disabled:no-underline"
            disabled={!!unavailable || busy}
            onClick={() =>
              setEdit({
                tableId: table.id,
                rowId: row.id,
                column: "summary",
                value: row.summary ?? "",
                title: `编辑响应位置 · ${row.scoreName}`,
              })
            }
          >
            {row.summary || "点击填写"}
          </button>
        ),
      },
    ];
  }

  function deviationColumns(table: RuleTable): Column<DeviationRow>[] {
    return [
      {
        key: "requirement",
        header: "要求",
        render: (row) => (
          <span title={row.requirement}>{row.requirement.slice(0, 80)}</span>
        ),
      },
      {
        key: "response",
        header: "响应",
        render: (row) => (
          <button
            type="button"
            className="text-left text-sm text-accent underline-offset-2 hover:underline"
            disabled={!!unavailable || busy}
            onClick={() =>
              setEdit({
                tableId: table.id,
                rowId: row.id,
                column: "response",
                value: row.response ?? "",
                title: "编辑响应",
              })
            }
          >
            {row.response || "点击填写"}
          </button>
        ),
      },
      {
        key: "conclusion",
        header: "结论",
        width: "w-28",
        render: (row) => (
          <button
            type="button"
            className="text-left text-sm text-accent underline-offset-2 hover:underline"
            disabled={!!unavailable || busy}
            onClick={() =>
              setEdit({
                tableId: table.id,
                rowId: row.id,
                column: "conclusion",
                value: row.conclusion,
                title: "编辑偏离结论",
              })
            }
          >
            {row.conclusion}
          </button>
        ),
      },
      {
        key: "note",
        header: "说明",
        render: (row) => (
          <button
            type="button"
            className="text-left text-sm text-accent underline-offset-2 hover:underline"
            disabled={!!unavailable || busy}
            onClick={() =>
              setEdit({
                tableId: table.id,
                rowId: row.id,
                column: "note",
                value: row.note ?? "",
                title: "编辑说明",
              })
            }
          >
            {row.note || "点击填写"}
          </button>
        ),
      },
    ];
  }

  return (
    <section
      role="region"
      aria-label="规则表"
      className="space-y-3 rounded-lg border border-line bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ListTree className="size-4 text-fg-muted" aria-hidden />
          <h3 className="text-sm font-medium text-fg">规则表</h3>
          {data && !data.available && <Badge tone="neutral">待人工核对</Badge>}
          {data?.allConfirmed && <Badge tone="done">已确认</Badge>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            unavailable={unavailable}
            disabled={busy}
            icon={RefreshCw}
            onClick={() =>
              act(() => window.projects.buildRuleTables(projectId))
            }
          >
            编制 / 刷新
          </Button>
          <Button
            size="sm"
            unavailable={unavailable}
            disabled={busy || !data?.tables.length}
            icon={Sparkles}
            onClick={() =>
              act(async () => {
                const preview =
                  await window.projects.readRuleTableDraftMaterial(projectId);
                setDraftPreview({
                  reviewKey: preview.reviewKey,
                  bytes: preview.bytes,
                  materialJson: preview.materialJson,
                  cells: preview.material.cells.length,
                });
              })
            }
          >
            AI 补叙述格
          </Button>
          <Button
            size="sm"
            variant="primary"
            unavailable={unavailable}
            disabled={busy || !data?.canConfirm}
            icon={Check}
            onClick={() =>
              act(() => window.projects.confirmRuleTables(projectId))
            }
          >
            确认规则表
          </Button>
        </div>
      </div>
      <p className="text-xs text-fg-subtle">{ruleTablesDescription(data)}</p>
      {data && !data.available && data.unavailable && (
        <p className="text-sm text-fg-subtle" role="status">
          {data.unavailable}
        </p>
      )}
      {!edit && !draftPreview && alert}
      {(data?.issues ?? [])
        .filter((i) => i.kind !== "unconfirmed")
        .map((issue) => (
          <p
            key={`${issue.kind}-${issue.tableId ?? ""}`}
            className="text-xs text-stale-fg"
          >
            {issue.message}
          </p>
        ))}
      {(data?.tables ?? []).map((table) => (
        <div key={table.id} className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-fg">
              {tableLabel(table.tableKey)}
            </span>
            <Badge
              tone={
                table.needsReview || table.status === "stale"
                  ? "stale"
                  : table.status === "confirmed"
                    ? "done"
                    : "pending"
              }
            >
              {statusLabel(table)}
            </Badge>
            {(table.needsReview || table.status === "stale") && (
              <Button
                size="sm"
                unavailable={unavailable}
                disabled={busy}
                onClick={() =>
                  act(() =>
                    window.projects.reviewRuleTable(projectId, table.id),
                  )
                }
              >
                已复核
              </Button>
            )}
          </div>
          {table.result.key === "score_index" ? (
            <DataTable
              columns={scoreColumns(table)}
              rows={table.result.rows}
              rowKey={(row) => row.id}
            />
          ) : (
            <DataTable
              columns={deviationColumns(table)}
              rows={table.result.rows}
              rowKey={(row) => row.id}
            />
          )}
        </div>
      ))}
      {!data?.tables.length &&
        !state.isLoading &&
        data?.available !== false && (
          <p className="text-sm text-fg-subtle">{ruleTablesEmptyHint(data)}</p>
        )}

      <Dialog
        open={Boolean(edit)}
        onOpenChange={(open) => !open && setEdit(null)}
        title={edit?.title ?? "编辑单元格"}
        footer={
          <>
            <Button onClick={() => setEdit(null)}>取消</Button>
            <Button
              variant="primary"
              disabled={busy || !edit}
              onClick={() => {
                if (!edit) return;
                act(
                  () =>
                    window.projects.updateRuleTableCell(projectId, {
                      tableId: edit.tableId,
                      rowId: edit.rowId,
                      column: edit.column,
                      value: edit.value,
                    }),
                  () => setEdit(null),
                );
              }}
            >
              保存
            </Button>
          </>
        }
      >
        {alert}
        <Field label="内容">
          <Input
            value={edit?.value ?? ""}
            onChange={(event) =>
              edit && setEdit({ ...edit, value: event.target.value })
            }
          />
        </Field>
      </Dialog>

      <Dialog
        open={Boolean(draftPreview)}
        onOpenChange={(open) => !open && setDraftPreview(null)}
        title="发送规则表叙述格起草"
        description="发送内容可能包含评分项名称、分值、章节标题和要求摘要。页码与偏离结论由程序或人工维护。"
        footer={
          <>
            <Button onClick={() => setDraftPreview(null)}>取消</Button>
            <Button
              variant="primary"
              disabled={
                busy || !config || !draftPreview || draftPreview.cells === 0
              }
              onClick={() => {
                if (!draftPreview) return;
                act(
                  async () => {
                    const revision = config?.revision;
                    if (!revision) throw new Error("请先配置文本模型。");
                    const result = await window.projects.runRuleTableDraft(
                      projectId,
                      {
                        runId: crypto.randomUUID(),
                        reviewKey: draftPreview.reviewKey,
                        settingsRevision: revision,
                      },
                    );
                    if (result.status !== "completed")
                      throw new Error(
                        result.message ?? `起草未完成（${result.status}）`,
                      );
                  },
                  () => setDraftPreview(null),
                );
              }}
            >
              确认发送
            </Button>
          </>
        }
      >
        <p className="text-sm text-fg">
          将发送 {draftPreview?.cells ?? 0} 个待填叙述格（约{" "}
          {draftPreview?.bytes ?? 0} 字节）给已配置的文本模型。
        </p>
        {!config && <p>请先配置文本模型。</p>}
        {draftPreview && (
          <details>
            <summary>查看发送材料</summary>
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all">
              {draftPreview.materialJson}
            </pre>
          </details>
        )}
        {alert}
        {draftPreview?.cells === 0 && (
          <p className="text-sm text-fg-subtle">当前没有需要 AI 补的单元格。</p>
        )}
      </Dialog>
    </section>
  );
}
