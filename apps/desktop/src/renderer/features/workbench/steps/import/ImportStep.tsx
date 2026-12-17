import { useQuery } from "@tanstack/react-query";
import { textModelSettingsKey } from "../../../../queries/textModel";
import { ConfirmRange } from "./ConfirmRange";
import { ConflictModelPanel } from "./ConflictModelPanel";
import { ScopeSelection } from "./ScopeSelection";
import { useState } from "react";
import { isDemoMode } from "../../../../queries/dataSource";
import { queryClient } from "../../../../queries/projects";
import type {
  AddendumDecisionKind,
  SourceImportItem,
  SourceRole,
  StepStatus,
} from "@chengtou/contracts";
import {
  ADDENDUM_DECISIONS,
  SOURCE_ROLES,
  SINGLE_SCOPE_ID,
} from "@chengtou/contracts";
import {
  AlertCircle,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FileType2,
  Lock,
  RefreshCw,
  FileMinus2,
} from "lucide-react";
import { Badge } from "../../../../components/Badge";
import { Button, IconButton } from "../../../../components/Button";
import { Section } from "../../../../components/Panel";
import { cn } from "../../../../lib/cn";
import {
  formatBytes,
  formatDateTime,
  formatNumber,
} from "../../../../lib/format";
import type { WorkbenchSnapshot } from "../../../../queries/viewModels";
import {
  ADDENDUM_DECISION_META,
  ADDENDUM_KIND_LABEL,
  NOT_AVAILABLE,
} from "../../../shared/labels";
import { AiMark } from "../../AiMark";
import { SourceRef } from "../../SourceRef";
import { StepFrame } from "../StepFrame";

const FILE_ICON = {
  docx: FileText,
  pdf: FileType2,
  xlsx: FileSpreadsheet,
} as const;
const ROLE_LABEL = {
  attachment: "附件",
  tender: "招标文件",
  addendum: "补遗",
  clarification: "澄清",
} as const;

export function ImportStep({
  data,
  status,
}: {
  data: WorkbenchSnapshot;
  status: StepStatus;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  function refreshSources() {
    return Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["workbench", data.project.id],
      }),
      queryClient.invalidateQueries({ queryKey: ["projects"] }),
    ]);
  }
  async function convertFile(sourceId: string) {
    setBusy(true);
    setMessage("");
    try {
      await window.projects.convertSource(data.project.id, sourceId);
      await refreshSources();
    } catch {
      setMessage("转换未完成，请检查项目目录后重试。");
    } finally {
      setBusy(false);
    }
  }
  async function removeFile(sourceId: string) {
    setBusy(true);
    setMessage("");
    try {
      if (await window.projects.removeSource(data.project.id, sourceId)) {
        await refreshSources();
        setMessage("已从当前范围移除文件，原件和历史出处已保留。");
      }
    } catch {
      await refreshSources();
      setMessage("移除未完成，请核对文件列表后重试。");
    } finally {
      setBusy(false);
    }
  }
  async function addFile(files?: File[]) {
    setBusy(true);
    setMessage("");
    try {
      const outcome = await window.projects.importSource(
        data.project.id,
        files,
      );
      if (!outcome.files.length) return;
      await refreshSources();
      const count = (state: SourceImportItem["result"]) =>
        outcome.files.filter((file) => file.result === state).length;
      const imported = count("imported");
      const duplicate = count("duplicate");
      const rejected = outcome.files.filter(
        (file) => file.result === "rejected",
      );
      const parts: string[] = [];
      if (imported) parts.push(`已导入 ${imported} 份原件`);
      if (duplicate) parts.push(`${duplicate} 份内容重复，未重复保存`);
      for (const file of rejected)
        parts.push(`${file.name}：${file.message ?? "没有导入"}`);
      setMessage(parts.join("；") + "。");
    } catch {
      await refreshSources();
      setMessage(
        "文件处理未完成。请检查文件和项目目录；原件已登记时可点击「转换原文」重试。",
      );
    } finally {
      setBusy(false);
    }
  }
  async function changeRole(sourceId: string, role: SourceRole) {
    setBusy(true);
    setMessage("");
    try {
      await window.projects.setSourceRole(data.project.id, sourceId, role);
      await refreshSources();
      setMessage("文件角色已更新，已锁定的工作范围需重新确认。");
    } catch {
      await refreshSources();
      setMessage("文件角色未更新，请刷新后重试。");
    } finally {
      setBusy(false);
    }
  }
  async function decide(key: string, decision: AddendumDecisionKind) {
    setBusy(true);
    setMessage("");
    try {
      await window.projects.decideAddendum(data.project.id, key, decision);
      await refreshSources();
      setMessage("补遗决议已保存。");
    } catch {
      await refreshSources();
      setMessage("补遗决议未保存，请刷新后重试。");
    } finally {
      setBusy(false);
    }
  }

  const opts = data.scopeOptions;
  const [selection, select] = useState<{ revision: string; id: string }>();
  const choice =
    opts &&
    (selection?.revision === opts.revision
      ? selection.id
      : (opts.confirmedId ??
        (opts.single
          ? SINGLE_SCOPE_ID
          : opts.candidates.length === 1
            ? opts.candidates[0].id
            : undefined)));
  const amendments = data.sources.some(
    (f) => f.role === "addendum" || f.role === "clarification",
  );
  const hasFiles = data.sources.length > 0;
  const [dragging, drag] = useState(false);
  const normalized = (name: string) =>
    name
      .replace(/\.(?:pdf|docx)$/i, "")
      .replace(/盖章版?|签章版?|[（()）\s_-]/g, "");
  const possibleDuplicates = data.sources.filter(
    (f) =>
      f.role === "tender" &&
      f.kind !== "xlsx" &&
      data.sources.some(
        (other) =>
          other.role === "tender" &&
          other.kind !== "xlsx" &&
          other.kind !== f.kind &&
          normalized(f.name) === normalized(other.name),
      ),
  );
  const pending = data.addenda.filter(
    (item) => item.decision === "pending",
  ).length;
  const completed =
    status === "completed" && !isDemoMode && choice === opts?.confirmedId;
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    enabled: hasFiles && !isDemoMode,
    queryFn: () => window.settings.readTextModel(),
  });
  const config =
    hasFiles && !completed && !isDemoMode && settings.data?.status === "ready"
      ? settings.data
      : undefined;
  return (
    <StepFrame
      step="import"
      status={status}
      description={
        config
          ? `智能解析将锁定范围的正文和表格发送至 ${config.model.model}（${config.model.baseUrl}）`
          : "可同时添加招标文件、附件、补遗和澄清。扫描件请先识别文字。"
      }
      actions={
        <>
          {hasFiles && (
            <>
              <Button
                icon={FilePlus2}
                onClick={() => void addFile()}
                disabled={busy}
                unavailable={isDemoMode ? "演示模式仅供预览" : undefined}
              >
                {busy ? "处理中…" : "添加文件"}
              </Button>
              <ConfirmRange
                projectId={data.project.id}
                choice={choice}
                revision={opts?.revision}
                busy={busy}
                setBusy={setBusy}
                completed={completed}
                modelRevision={config?.revision}
                refresh={refreshSources}
                unavailable={
                  isDemoMode
                    ? "演示模式仅供预览"
                    : busy || !choice || !opts?.ready
                      ? "请检查文件转换状态和标段选择"
                      : pending
                        ? `还有 ${pending} 条补遗条款待确认`
                        : undefined
                }
              />
            </>
          )}
        </>
      }
    >
      <div
        className={cn(
          "@container min-h-full space-y-4 p-5",
          dragging && "bg-accent-soft",
        )}
        onDragOver={(e) => {
          e.preventDefault();
          if (!busy && !isDemoMode) drag(true);
        }}
        onDragLeave={(e) => {
          if (
            !(e.relatedTarget instanceof Node) ||
            !e.currentTarget.contains(e.relatedTarget)
          )
            drag(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          drag(false);
          if (!busy && !isDemoMode && e.dataTransfer.files.length)
            void addFile(Array.from(e.dataTransfer.files));
        }}
      >
        {message && (
          <p role="status" className="text-sm">
            {message}
          </p>
        )}
        {!hasFiles ? (
          <button
            type="button"
            aria-label="添加文件"
            className="flex w-full flex-col items-center gap-3 rounded-lg border-2 border-dashed border-line-strong bg-surface py-16 hover:border-accent hover:bg-accent-soft disabled:opacity-60"
            disabled={busy || isDemoMode}
            onClick={() => void addFile()}
          >
            <FilePlus2 className="size-8 text-accent-text" />
            <strong>
              {busy ? "正在导入…" : "拖拽文件到这里，或点击添加文件"}
            </strong>
            <span className="text-sm text-fg-muted">
              支持 DOCX、PDF、XLSX，可多选
            </span>
          </button>
        ) : (
          <>
            <Section title={"已添加 " + data.sources.length + " 份文件"} flush>
              <table className="w-full table-fixed border-collapse text-left text-sm">
                <thead className="bg-subtle text-xs text-fg-subtle">
                  <tr className="h-8 border-b border-line">
                    <th className="px-4 font-medium">文件</th>
                    <th className="w-36 px-3 font-medium">类型</th>
                    <th className="w-28 px-3 font-medium">状态</th>
                  </tr>
                </thead>
                <tbody>
                  {data.sources.map((file) => {
                    const Icon = FILE_ICON[file.kind];
                    return (
                      <tr
                        key={file.id}
                        className="border-b border-line last:border-b-0"
                      >
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <Icon
                              className="size-4 shrink-0 text-fg-subtle"
                              strokeWidth={1.5}
                            />
                            <span
                              title={file.name}
                              className="truncate font-medium text-fg"
                            >
                              {file.name}
                            </span>
                            {!isDemoMode && (
                              <IconButton
                                size="sm"
                                icon={FileMinus2}
                                label={`移除${file.name}`}
                                unavailable={busy ? "正在处理文件" : undefined}
                                onClick={() => void removeFile(file.id)}
                              />
                            )}
                          </div>
                          <details className="pl-6 text-xs text-fg-muted">
                            <summary className="cursor-pointer">详情</summary>
                            {formatBytes(file.sizeBytes)} ·{" "}
                            {formatNumber(file.blockCount ?? 0)} 块 ·{" "}
                            {formatDateTime(file.importedAt)}
                          </details>
                          {file.error && (
                            <div className="mt-1 flex items-start gap-1.5 pl-6 text-xs text-failed-fg">
                              <Lock className="mt-0.5 size-3 shrink-0" />
                              {file.error}
                            </div>
                          )}
                        </td>
                        <td className="px-3">
                          {isDemoMode ? (
                            <Badge outline>{ROLE_LABEL[file.role]}</Badge>
                          ) : (
                            <select
                              aria-label={`${file.name}的文件角色`}
                              className="rounded-md border border-line-strong bg-surface px-2 py-1 text-fg"
                              disabled={busy}
                              value={file.role}
                              onChange={(event) =>
                                void changeRole(
                                  file.id,
                                  event.currentTarget.value as SourceRole,
                                )
                              }
                            >
                              {SOURCE_ROLES.map((role) => (
                                <option key={role} value={role}>
                                  {ROLE_LABEL[role]}
                                </option>
                              ))}
                            </select>
                          )}
                        </td>
                        <td className="px-3">
                          {file.status === "pending" ? (
                            <Button
                              size="sm"
                              disabled={busy}
                              onClick={() => convertFile(file.id)}
                            >
                              转换原文
                            </Button>
                          ) : file.status === "converted" ? (
                            <Badge tone="done" dot>
                              已转换
                            </Badge>
                          ) : (
                            <div className="flex items-center gap-1">
                              <Badge tone="failed" dot>
                                转换失败
                              </Badge>
                              <IconButton
                                size="sm"
                                icon={RefreshCw}
                                label="重试转换"
                                onClick={() => convertFile(file.id)}
                                unavailable={
                                  isDemoMode
                                    ? NOT_AVAILABLE
                                    : busy
                                      ? "正在处理文件"
                                      : undefined
                                }
                              />
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Section>

            {possibleDuplicates.length > 0 && (
              <Section
                title="可能是同一文件的不同版本"
                description="请核对内容。可移除无需解析的版本，原件仍保留在项目中。"
              >
                {possibleDuplicates.map((file) => (
                  <div
                    key={file.id}
                    className="flex items-center justify-between gap-2 text-sm"
                  >
                    <span className="truncate">{file.name}</span>
                    <Button
                      disabled={busy || isDemoMode}
                      onClick={() => void removeFile(file.id)}
                    >
                      移出解析范围
                    </Button>
                  </div>
                ))}
              </Section>
            )}
            {data.scopeOptions ? (
              <ScopeSelection
                key={data.project.id + data.scopeOptions.revision}
                options={data.scopeOptions}
                chosen={choice}
                setChosen={(id) =>
                  select({ id, revision: data.scopeOptions!.revision })
                }
                disabled={busy}
              />
            ) : (
              <Section
                title="投标标段"
                description="AI 从招标文件中识别出的标段"
                actions={
                  data.bidScopeProvenance && (
                    <AiMark provenance={data.bidScopeProvenance} />
                  )
                }
              >
                <div className="space-y-2">
                  {data.bidScopes.map((scope) => (
                    <div
                      key={scope.id}
                      className={cn(
                        "rounded-md border px-3 py-2.5",
                        scope.selected
                          ? "border-accent bg-accent-soft"
                          : "border-line",
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            "text-base font-semibold",
                            scope.selected ? "text-accent-text" : "text-fg",
                          )}
                        >
                          {scope.name}
                        </span>
                        {scope.selected && (
                          <Badge tone="accent">本次投标</Badge>
                        )}
                        <span className="ml-auto text-sm font-semibold text-fg tabular-nums">
                          {scope.budget}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-xs text-fg-subtle">
                        {scope.summary}
                        <SourceRef target={scope.source} />
                      </div>
                    </div>
                  ))}
                </div>
              </Section>
            )}

            {amendments && (
              <>
                <details className="space-y-3">
                  <summary className="cursor-pointer rounded-md border border-line bg-surface px-4 py-3 text-sm font-medium">
                    {pending ? "有 " + pending + " 条变更待确认" : "补遗与澄清"}{" "}
                    · 查看对照与识别选项
                  </summary>
                  <Section
                    title="补遗与澄清对照"
                    description="补遗修改、补充或废止的条款，需逐条确认以哪份为准"
                    flush
                  >
                    {data.addenda.length === 0 ? (
                      <p className="px-4 py-3 text-sm text-fg-muted">
                        当前没有需要确认的补遗或澄清条款。
                      </p>
                    ) : (
                      <ul className="divide-y divide-line">
                        {data.addenda.map((item) => {
                          const meta = ADDENDUM_DECISION_META[item.decision];
                          return (
                            <li key={item.key} className="px-4 py-3">
                              <div className="flex items-center gap-2">
                                {item.decision === "pending" && (
                                  <AlertCircle className="size-3.5 text-pending-fg" />
                                )}
                                <Badge outline>
                                  {ADDENDUM_KIND_LABEL[item.kind]}
                                </Badge>
                                {item.origin === "model" && (
                                  <Badge outline>AI 识别</Badge>
                                )}
                                <span className="text-base font-medium text-fg">
                                  {item.clause
                                    ? `条款 ${item.clause}`
                                    : "未引用条款号"}
                                </span>
                                <Badge tone={meta.tone} className="ml-auto">
                                  {meta.label}
                                </Badge>
                              </div>
                              <p className="mt-1 text-sm text-fg-muted">
                                {item.change}
                              </p>
                              <div className="mt-1.5 flex items-center gap-1.5 text-2xs text-fg-subtle">
                                {item.original && (
                                  <>
                                    原文 <SourceRef target={item.original} />
                                    <span className="mx-1">→</span>
                                  </>
                                )}
                                补遗 <SourceRef target={item.revised} />
                              </div>
                              <div className="mt-2 flex items-center gap-2">
                                {ADDENDUM_DECISIONS.map((decision) => (
                                  <Button
                                    key={decision}
                                    size="sm"
                                    variant={
                                      item.decision === decision
                                        ? "primary"
                                        : "secondary"
                                    }
                                    disabled={busy}
                                    unavailable={
                                      isDemoMode ? NOT_AVAILABLE : undefined
                                    }
                                    onClick={() =>
                                      void decide(item.key, decision)
                                    }
                                  >
                                    {ADDENDUM_DECISION_META[decision].label}
                                  </Button>
                                ))}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </Section>
                  {!isDemoMode && (
                    <ConflictModelPanel projectId={data.project.id} />
                  )}
                </details>
              </>
            )}
          </>
        )}
      </div>
    </StepFrame>
  );
}
