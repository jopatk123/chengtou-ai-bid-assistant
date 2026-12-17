import type { ModelActivity } from "@chengtou/contracts";
import { completeText, type TextModel } from "./chat-completions";
import { generateImage } from "./image-generations";

type Listener = (tasks: ModelActivity[]) => void;
const tasks = new Map<number, () => ModelActivity>();
const listeners = new Set<Listener>();
let sequence = 0;
let timer: ReturnType<typeof setInterval> | undefined;

function publish() {
  if (!listeners.size) return;
  const snapshot = Array.from(tasks.values(), (read) => read());
  for (const listener of listeners) listener(snapshot);
}

export function watchModels(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function begin(title: string, model: { model: string; apiKey: string }) {
  const task: ModelActivity = {
    id: ++sequence,
    title,
    model: model.model,
    startedAt: Date.now(),
    phase: "waiting",
    text: "",
  };
  tasks.set(task.id, () => ({
    ...task,
    tender: task.tender && { ...task.tender },
    text: task.text.replaceAll(model.apiKey, "[已隐藏]"),
  }));
  // 只在有任务时推送快照，避免逐 token 触发 IPC 和界面重绘。
  timer ??= setInterval(publish, 200);
  function finish() {
    tasks.delete(task.id);
    if (!tasks.size) {
      clearInterval(timer);
      timer = undefined;
    }
    publish();
  }
  return { task, finish };
}

export function startTextPreview(
  title: string,
  model: TextModel,
  run = completeText,
) {
  const { task, finish } = begin(title, model);
  const send: typeof completeText = async (
    config,
    messages,
    limit,
    signal,
    request,
  ) => {
    task.phase = "waiting";
    task.text = "";
    return run(config, messages, limit, signal, request, (delta) => {
      if (delta.type === "thinking") {
        if (!task.text) task.phase = "thinking";
      } else {
        task.phase = "writing";
        task.text = (task.text + delta.text).slice(-6000);
      }
    });
  };
  return { task, send, finish };
}

export function liveText(title: string): typeof completeText {
  return async (...args) => {
    const preview = startTextPreview(title, args[0]);
    try {
      return await preview.send(...args);
    } finally {
      preview.finish();
    }
  };
}

export function liveImage(title: string): typeof generateImage {
  return async (model, prompt, size, signal, request) => {
    const { task, finish } = begin(title, model);
    task.size = size;
    task.phase = "request";
    try {
      return await generateImage(
        model,
        prompt,
        size,
        signal,
        request,
        (phase) => {
          task.phase = phase;
        },
      );
    } finally {
      finish();
    }
  };
}
