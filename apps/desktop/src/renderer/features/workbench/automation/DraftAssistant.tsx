import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "../../../components/Button";
import { Dialog } from "../../../components/Dialog";
import { isDemoMode } from "../../../queries/dataSource";
import { queryClient } from "../../../queries/projects";
import { textModelSettingsKey } from "../../../queries/textModel";
import type { StepKey, StepStates, WorkMode } from "@chengtou/contracts";
import { formalTodos } from "./formalTodos";
import { runBidDraft } from "./runBidDraft";
import { BusinessTodos } from "./BusinessTodos";
import { TechnicalDraftCancelledError } from "./technical-draft-stop";
type Options = Parameters<typeof runBidDraft>[3];

type DraftPhase = "idle" | "running" | "failed";

type DraftSession = {
  projectId: string | null;
  phase: DraftPhase;
  message: string;
  mode?: WorkMode;
};

type AuthPreview = {
  technical: boolean;
  business: boolean;
  revision?: string;
  model: string;
  baseUrl: string;
};

const listeners = new Set<() => void>();
let session: DraftSession = { projectId: null, phase: "idle", message: "" };
let controller: AbortController | null = null;
let runSeq = 0;

function emit(next: DraftSession) {
  session = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot() {
  return session;
}

function aborted(error: unknown, signal: AbortSignal) {
  return (
    signal.aborted ||
    error instanceof TechnicalDraftCancelledError ||
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

function refreshCaches(projectId: string) {
  void queryClient.invalidateQueries({
    predicate: (query) =>
      query.queryKey.includes(projectId) || query.queryKey[0] === "projects",
  });
}

async function startDraft(projectId: string, options: Options) {
  if (session.phase === "running" && session.projectId === projectId) return;
  const seq = ++runSeq;
  controller?.abort();
  const ac = new AbortController();
  controller = ac;
  emit({
    projectId,
    mode: options.mode,
    phase: "running",
    message: "正在准备材料…",
  });
  try {
    const summary = await runBidDraft(
      projectId,
      ac.signal,
      (message) => {
        if (seq !== runSeq) return;
        emit({ projectId, mode: options.mode, phase: "running", message });
      },
      options,
    );
    if (seq !== runSeq) return;
    emit({
      projectId,
      mode: options.mode,
      phase: "idle",
      message: ac.signal.aborted ? "已停止后续操作" : summary,
    });
  } catch (error) {
    if (seq !== runSeq) return;
    if (aborted(error, ac.signal)) {
      emit({
        projectId,
        mode: options.mode,
        phase: "idle",
        message:
          error instanceof Error && error.message
            ? error.message
            : "已停止后续操作",
      });
      return;
    }
    emit({
      projectId,
      mode: options.mode,
      phase: "failed",
      message:
        error instanceof Error && error.message
          ? error.message
          : "制作未完成，可重试",
    });
  } finally {
    if (controller === ac) controller = null;
    refreshCaches(projectId);
  }
}

function cancelDraft() {
  controller?.abort();
}

function abandonOtherProject(projectId: string, mode: WorkMode) {
  if (
    session.phase !== "running" ||
    (session.projectId === projectId && session.mode === mode)
  )
    return;
  runSeq += 1;
  controller?.abort();
  controller = null;
  emit({ projectId: null, phase: "idle", message: "" });
}

type DraftAssistantProps = {
  projectId: string;
  mode: WorkMode;
  steps: StepStates;
  blockingScoreCount?: number;
  locked: boolean;
  confirmed: boolean;
  onBusiness: (
    target: "business-tasks" | "business-prices" | "business-rules",
  ) => void;
  onLocate: (step: StepKey) => void;
};

export function DraftAssistant({
  projectId,
  mode,
  steps,
  blockingScoreCount,
  locked,
  confirmed,
  onBusiness,
  onLocate,
}: DraftAssistantProps) {
  const sessionState = useSyncExternalStore(subscribe, snapshot, snapshot);
  const [auth, setAuth] = useState<AuthPreview | null>(null);
  const business = mode !== "technical" && confirmed;
  const technical = mode !== "business" && locked;
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
    enabled: !isDemoMode,
  });
  const config = settings.data?.status === "ready" ? settings.data : undefined;
  const todos = formalTodos({ mode, steps, blockingScoreCount });
  const mine =
    sessionState.projectId === projectId && sessionState.mode === mode;
  const running = mine && sessionState.phase === "running";
  const failed = mine && sessionState.phase === "failed";

  useEffect(() => {
    abandonOtherProject(projectId, mode);
  }, [projectId, mode]);

  if (isDemoMode) return null;
  const unavailable = business
    ? undefined
    : mode === "business"
      ? "请先确认投标模板"
      : !locked
        ? "请先锁定招标范围"
        : settings.isPending
          ? "正在读取模型配置"
          : !config
            ? "请先在设置中保存文本模型"
            : undefined;
  const action =
    mode === "business"
      ? "自动回填"
      : mode === "full" && business
        ? "自动制作"
        : "自动起草";
  function begin(local: boolean) {
    if (!auth || running || (auth.business && !business)) return;
    if (!local && (!config || auth.revision !== config.revision)) return;
    setAuth(null);
    void startDraft(projectId, {
      mode,
      technical: !local && auth.technical,
      business: local || auth.business,
      revision: local ? undefined : auth.revision,
    });
  }

  return (
    <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-surface px-3 py-1 text-xs">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {running ? (
          <>
            <span role="status" className="max-w-xl truncate text-fg-muted">
              {sessionState.message}
            </span>
            <Button size="sm" onClick={cancelDraft}>
              取消
            </Button>
          </>
        ) : (
          <>
            <Button
              size="sm"
              variant="primary"
              icon={Sparkles}
              unavailable={unavailable}
              onClick={() => {
                if (!config && !business) return;
                setAuth({
                  technical: technical && !!config,
                  business,
                  revision: config?.revision,
                  model: config?.model.model ?? "",
                  baseUrl: config?.model.baseUrl ?? "",
                });
              }}
            >
              {failed ? "重试" + action : action}
            </Button>
            {mine && sessionState.message && (
              <span
                title={sessionState.message}
                role={failed ? "alert" : "status"}
                className={
                  failed
                    ? "max-w-xl truncate text-failed-fg"
                    : "max-w-xl truncate text-fg-muted"
                }
              >
                {sessionState.message}
              </span>
            )}
          </>
        )}
      </div>
      {business && <BusinessTodos projectId={projectId} onOpen={onBusiness} />}
      {todos.length > 0 && (
        <nav
          aria-label="待办"
          className="ml-auto flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"
        >
          <span className="text-fg-subtle">待办</span>
          {todos.map((todo) => (
            <button
              key={todo.id}
              type="button"
              className="max-w-56 truncate text-accent-text hover:underline"
              onClick={() => onLocate(todo.step)}
            >
              {todo.title}
            </button>
          ))}
        </nav>
      )}
      <Dialog
        open={auth !== null}
        onOpenChange={(open) => {
          if (!open) setAuth(null);
        }}
        title={
          mode === "technical"
            ? "授权自动起草技术正文"
            : mode === "business"
              ? "商务回填"
              : "选择制作内容"
        }
        description="切换步骤可继续运行。取消会停止后续操作，已发出的请求无法撤回，已保存的结果会保留。"
        footer={
          <>
            <Button onClick={() => setAuth(null)}>返回核对</Button>
            {business && (
              <Button disabled={running} onClick={() => begin(true)}>
                仅本地回填
              </Button>
            )}
            {auth?.revision && (
              <Button
                variant="primary"
                disabled={
                  running ||
                  config?.revision !== auth.revision ||
                  (!auth.technical && !auth.business) ||
                  (auth.business && !business)
                }
                onClick={() => begin(false)}
              >
                授权并开始
              </Button>
            )}
          </>
        }
      >
        {auth && (
          <div className="space-y-3 text-sm">
            {business && (
              <p>
                本地回填使用项目和企业资料。仅本地回填不会调用模型，也不会起草技术正文。
              </p>
            )}
            {!auth.revision && <p>配置文本模型后可继续生成 AI 候选。</p>}
            {auth.revision && (
              <>
                <p className="break-all">
                  模型 {auth.model} · {auth.baseUrl}
                </p>
                {technical && (
                  <label className="block">
                    <input
                      type="checkbox"
                      checked={auth.technical}
                      onChange={(e) =>
                        setAuth({ ...auth, technical: e.target.checked })
                      }
                    />{" "}
                    起草技术正文
                  </label>
                )}
                {auth.technical && (
                  <p>
                    确认符合条件的解析、目录与服务期限，发送招标要求、评分、写作计划、事实、原文和引用资料。仅采用检查通过的空白小节候选。
                  </p>
                )}
                {business && (
                  <label className="block">
                    <input
                      type="checkbox"
                      checked={auth.business}
                      onChange={(e) =>
                        setAuth({ ...auth, business: e.target.checked })
                      }
                    />{" "}
                    商务回填并生成 AI 候选
                  </label>
                )}
                {auth.business && (
                  <p>
                    先本地取值，再发送模板章节标题、待填字段及上下文、相关项目和企业资料。请核对候选、报价、人员、签章和附件。
                  </p>
                )}
                {config?.revision !== auth.revision && (
                  <p role="alert">模型已变化，请重新打开授权窗口。</p>
                )}
              </>
            )}
            {mode === "full" && !business && (
              <p>模板尚未确认，本次只起草技术正文。</p>
            )}
          </div>
        )}
      </Dialog>
    </div>
  );
}
