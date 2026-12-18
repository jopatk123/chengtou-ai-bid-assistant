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
import {
  runTechnicalDraft,
  TechnicalDraftCancelledError,
} from "./runTechnicalDraft";

export const DRAFT_SEND_SCOPE = [
  "已锁定范围内的招标解析结果（项目信息、项目概述、甲方信息、技术评分、交货和服务要求、响应文件要求）",
  "确认满足条件的解析结果和无冲突的服务期限",
  "生成并确认技术目录",
  "各节写作计划",
  "批量正文材料：写作计划、已确认事实、原文摘录及引用材料",
  "对空白小节中通过检查的候选做安全采用",
] as const;

type DraftPhase = "idle" | "running" | "failed";

type DraftSession = {
  projectId: string | null;
  phase: DraftPhase;
  message: string;
};

type AuthPreview = {
  revision: string;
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

async function startDraft(projectId: string, revision: string) {
  if (session.phase === "running" && session.projectId === projectId) return;
  const seq = ++runSeq;
  controller?.abort();
  const ac = new AbortController();
  controller = ac;
  emit({ projectId, phase: "running", message: "正在自动起草…" });
  try {
    await runTechnicalDraft(
      projectId,
      ac.signal,
      (message) => {
        if (seq !== runSeq) return;
        emit({ projectId, phase: "running", message });
      },
      revision,
    );
    if (seq !== runSeq) return;
    emit({
      projectId,
      phase: "idle",
      message: ac.signal.aborted ? "已取消自动起草" : session.message,
    });
  } catch (error) {
    if (seq !== runSeq) return;
    if (aborted(error, ac.signal)) {
      emit({
        projectId,
        phase: "idle",
        message:
          error instanceof Error && error.message
            ? error.message
            : "已取消自动起草",
      });
      return;
    }
    emit({
      projectId,
      phase: "failed",
      message:
        error instanceof Error && error.message
          ? error.message
          : "自动起草失败，可重试",
    });
  } finally {
    if (controller === ac) controller = null;
    refreshCaches(projectId);
  }
}

function cancelDraft() {
  controller?.abort();
}

function abandonOtherProject(projectId: string) {
  if (session.phase !== "running" || session.projectId === projectId) return;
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
  onLocate: (step: StepKey) => void;
};

export function DraftAssistant({
  projectId,
  mode,
  steps,
  blockingScoreCount,
  locked,
  onLocate,
}: DraftAssistantProps) {
  const sessionState = useSyncExternalStore(subscribe, snapshot, snapshot);
  const [auth, setAuth] = useState<AuthPreview | null>(null);
  const showDraft = !isDemoMode && mode !== "business";
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
    enabled: showDraft,
  });
  const config = settings.data?.status === "ready" ? settings.data : undefined;
  const todos = formalTodos({ mode, steps, blockingScoreCount });
  const mine = sessionState.projectId === projectId;
  const running = mine && sessionState.phase === "running";
  const failed = mine && sessionState.phase === "failed";

  useEffect(() => {
    abandonOtherProject(projectId);
  }, [projectId]);

  if (isDemoMode || (!showDraft && todos.length === 0)) return null;

  const unavailable = settings.isPending
    ? "正在读取模型配置"
    : !config
      ? "请先在设置中保存文本模型"
      : locked
        ? undefined
        : "请先锁定招标范围";

  return (
    <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-surface px-3 py-1 text-xs">
      {showDraft && (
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
                  if (!config) return;
                  setAuth({
                    revision: config.revision,
                    model: config.model.model,
                    baseUrl: config.model.baseUrl,
                  });
                }}
              >
                {failed ? "重试自动起草" : "自动起草"}
              </Button>
              {mine && sessionState.message && (
                <span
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
      )}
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
        title="授权自动起草技术正文"
        description="一次授权后连续确认解析、生成并确认目录、补齐计划并批量起草正文；只安全采用空白且通过检查的候选。切页不中断，切换项目会取消。"
        footer={
          <>
            <Button onClick={() => setAuth(null)}>返回核对</Button>
            <Button
              variant="primary"
              disabled={
                !auth || !config || auth.revision !== config.revision || running
              }
              onClick={() => {
                if (!auth || !config || auth.revision !== config.revision)
                  return;
                setAuth(null);
                void startDraft(projectId, auth.revision);
              }}
            >
              授权并开始
            </Button>
          </>
        }
      >
        {auth && (
          <dl className="space-y-2 text-sm">
            <div>
              <dt className="font-medium">服务地址</dt>
              <dd className="break-all text-fg-muted">{auth.baseUrl}</dd>
            </div>
            <div>
              <dt className="font-medium">模型</dt>
              <dd className="break-all text-fg-muted">{auth.model}</dd>
            </div>
            <div>
              <dt className="font-medium">发送内容范围</dt>
              <dd>
                <ul className="list-disc space-y-1 pl-5 text-fg-muted">
                  {DRAFT_SEND_SCOPE.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </dd>
            </div>
          </dl>
        )}
      </Dialog>
    </div>
  );
}
