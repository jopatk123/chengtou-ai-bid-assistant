import type { ModelActivity } from "@chengtou/contracts";
import { ChevronDown, ChevronUp, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, IconButton } from "../components/Button";
import { isDemoMode } from "../queries/dataSource";

// 仅用于阅读尚未闭合的 JSON。最终清单仍由主进程对完整响应逐条核实。
function readable(text: string) {
  const lines: string[] = [];
  for (const match of text.matchAll(
    /"(label|quote|action)"\s*:\s*"((?:[^"\\]|\\.)*)/gu,
  )) {
    const [, field, value] = match;
    if (!value) continue;
    const prefix =
      field === "label" ? "\n● " : field === "action" ? "建议  " : "";
    lines.push(prefix + value.replaceAll('\\"', '"').replaceAll("\\n", "\n"));
  }
  return lines.join("\n").trim();
}

export function ModelPreview() {
  const [tasks, setTasks] = useState<ModelActivity[]>([]);
  // 演示模式没有 preload bridge，没有模型活动可监听。
  useEffect(
    () =>
      isDemoMode ? undefined : window.projects.watchModelActivity(setTasks),
    [],
  );
  return tasks.length ? <LivePanel tasks={tasks} /> : null;
}

function LivePanel({ tasks }: { tasks: ModelActivity[] }) {
  const [mini, setMini] = useState(false);
  const [selected, select] = useState<number>();
  const preview = tasks.find((t) => t.id === selected) ?? tasks[0];
  const [raw, setRaw] = useState(false);
  const [paused, setPaused] = useState(false);
  const [now, setNow] = useState(Date.now);
  const output = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - preview.startedAt) / 1000));
  const elapsed =
    Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  const status = {
    request: "正在生成图片",
    download: "正在下载图片",
    output: "正在检查图片",
    waiting: "等待模型响应",
    thinking: "模型正在思考",
    writing: "模型正在输出",
  }[preview.phase];
  const text = raw || !preview.tender ? preview.text : readable(preview.text);
  useEffect(() => {
    if (!paused && output.current)
      output.current.scrollTop = output.current.scrollHeight;
  }, [text, paused, mini]);
  return createPortal(
    <aside
      aria-label={preview.title + "实时输出"}
      className="fixed right-5 bottom-6 z-[60] pointer-events-auto w-[390px] max-w-[90vw] overflow-hidden rounded-xl border border-line-strong bg-surface text-sm text-fg shadow-xl"
    >
      <div className="flex items-center gap-2 bg-subtle px-3 py-2">
        <LoaderCircle className="size-4 animate-spin text-accent" aria-hidden />
        <strong className="flex-1">
          {preview.title} · {status}
        </strong>
        <span className="text-xs text-fg-muted tabular-nums">{elapsed}</span>
        <IconButton
          size="sm"
          label={mini ? "展开实时输出" : "收起实时输出"}
          icon={mini ? ChevronUp : ChevronDown}
          onClick={() => setMini(!mini)}
        />
      </div>
      {!mini && (
        <>
          <div className="space-y-1 px-4 py-3">
            {tasks.length > 1 && (
              <select
                aria-label="切换模型任务"
                className="w-full rounded border border-line bg-surface p-1"
                value={preview.id}
                onChange={(e) => {
                  select(Number(e.target.value));
                  setPaused(false);
                  setRaw(false);
                }}
              >
                {tasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} #{t.id} · {t.model}
                  </option>
                ))}
              </select>
            )}
            {preview.tender && (
              <p className="font-medium">{preview.tender.progress}</p>
            )}
            <p className="text-xs text-fg-muted wrap-anywhere">
              {preview.model} {preview.size && " · " + preview.size}
              {preview.tender && (
                <>
                  {" "}
                  · 第 {preview.tender.calls} 次调用 · 已匹配原文{" "}
                  {preview.tender.verified} 条
                </>
              )}
            </p>
          </div>
          {!preview.size && (
            <>
              <pre
                ref={output}
                className="mx-3 h-40 max-h-[34vh] overflow-auto rounded-md bg-subtle p-3 font-sans text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap"
                onScroll={(e) => {
                  const el = e.currentTarget;
                  setPaused(
                    el.scrollHeight - el.clientHeight - el.scrollTop > 12,
                  );
                }}
              >
                {text ||
                  (preview.text
                    ? "正在整理返回的条款…"
                    : "正文返回后会在这里显示。")}
              </pre>
              <div className="flex items-center justify-between px-3 py-2 text-xs text-fg-muted">
                {paused ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setPaused(false)}
                  >
                    回到最新
                  </Button>
                ) : (
                  <span>实时预览 · 尚未核验</span>
                )}
                {preview.tender && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setRaw(!raw);
                      setPaused(false);
                    }}
                  >
                    {raw ? "查看条款" : "查看原始输出"}
                  </Button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </aside>,
    document.body,
  );
}
