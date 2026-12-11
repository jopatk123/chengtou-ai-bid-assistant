import { createHmac, randomBytes, randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type {
  SaveTextModelResult,
  SaveTextModelSettings,
  TextModelSettings,
  TextModelTestResult,
} from "@chengtou/contracts";
import {
  completeText,
  modelEndpoint,
  type TextModel,
} from "../ai/chat-completions";

type Document = Record<string, unknown>;
type Loaded = {
  document: Document;
  raw: string;
  recovered: boolean;
  model?: TextModel;
};
type File =
  | { status: "missing" | "invalid" }
  | ({ status: "loaded" } & Omit<Loaded, "recovered">);

function object(value: unknown): value is Document {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseModel(value: unknown): TextModel | undefined {
  if (!object(value)) return;
  const { baseUrl, apiKey, model, jsonMode, timeoutMs } = value;
  if (
    typeof baseUrl !== "string" ||
    typeof apiKey !== "string" ||
    typeof model !== "string" ||
    typeof timeoutMs !== "number" ||
    typeof jsonMode !== "boolean"
  )
    return;
  if (baseUrl.length > 2048 || model.length > 200 || apiKey.length > 8192)
    return;

  const config = {
    baseUrl: baseUrl.trim(),
    apiKey,
    model: model.trim(),
    jsonMode,
    timeoutMs,
  };
  if (modelEndpoint(config)) return config;
}

function readConfig(path: string): File {
  try {
    const raw = readFileSync(path, "utf8");
    const document: unknown = JSON.parse(raw);
    if (!object(document)) return { status: "invalid" };
    const model = parseModel(document.textModel);
    return document.textModel === undefined || model
      ? { status: "loaded", document, raw, model }
      : { status: "invalid" };
  } catch (error) {
    return {
      status:
        error instanceof Error && "code" in error && error.code === "ENOENT"
          ? "missing"
          : "invalid",
    };
  }
}

function writeConfig(path: string, raw: string): void {
  const temp = path + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(temp, raw, { mode: 0o600, flag: "wx" });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

export class TextModelSettingsStore {
  private readonly key = randomBytes(32);
  private readonly primary: string;
  private readonly backup: string;

  constructor(private readonly folder: string) {
    this.primary = join(folder, "user_config.json");
    this.backup = join(folder, "user_config.backup.json");
  }

  private load(): Loaded | undefined {
    const current = readConfig(this.primary);
    if (current.status === "loaded") return { ...current, recovered: false };
    const backup = readConfig(this.backup);
    if (backup.status === "loaded") return { ...backup, recovered: true };
    if (current.status === "missing" && backup.status === "missing")
      return { document: {}, raw: "", recovered: false };
  }

  private revision({ raw, recovered }: Loaded): string {
    return createHmac("sha256", this.key)
      .update(recovered ? "backup\n" : "primary\n")
      .update(raw)
      .digest("hex");
  }

  private projection(loaded: Loaded): TextModelSettings {
    const revision = this.revision(loaded);
    if (!loaded.model) return { status: "empty", revision };
    const { baseUrl, model, jsonMode, timeoutMs } = loaded.model;
    return {
      status: "ready",
      revision,
      recovered: loaded.recovered,
      model: { baseUrl, model, jsonMode, timeoutMs },
    };
  }

  read(): TextModelSettings {
    const loaded = this.load();
    return loaded ? this.projection(loaded) : { status: "unreadable" };
  }

  /** Main-process access only. Never send this value over IPC. */
  activeModel(): TextModel | undefined {
    return this.load()?.model;
  }

  select(expectedRevision: string) {
    const loaded = this.load();
    if (!loaded?.model) return { status: "model_unavailable" } as const;
    if (expectedRevision !== this.revision(loaded))
      return { status: "settings_changed" } as const;
    return { status: "ready", model: loaded.model } as const;
  }

  save(request: SaveTextModelSettings): SaveTextModelResult {
    const loaded = this.load();
    if (!loaded) return { status: "unreadable" };
    if (!object(request) || request.expectedRevision !== this.revision(loaded))
      return { status: "changed" };
    if (!object(request.model)) return { status: "invalid" };
    const apiKey =
      request.apiKey === undefined ? loaded.model?.apiKey : request.apiKey;
    const model = parseModel({ ...request.model, apiKey });
    if (!model) return { status: "invalid" };
    if (
      request.apiKey === undefined &&
      loaded.model &&
      new URL(model.baseUrl).origin !== new URL(loaded.model.baseUrl).origin
    )
      return { status: "key_required" };

    const document = {
      ...loaded.document,
      textModel: {
        ...(object(loaded.document.textModel) ? loaded.document.textModel : {}),
        ...model,
      },
    };
    const raw = JSON.stringify(document, null, 2) + "\n";
    try {
      mkdirSync(this.folder, { mode: 0o700, recursive: true });
      if (!loaded.recovered && loaded.raw) writeConfig(this.backup, loaded.raw);
      writeConfig(this.primary, raw);
    } catch {
      return { status: "write_failed" };
    }
    const settings = this.projection({
      raw,
      document,
      model,
      recovered: false,
    });
    if (settings.status !== "ready") throw new Error("模型设置保存失败。");
    return { status: "saved", settings };
  }

  async test(expectedRevision: string): Promise<TextModelTestResult> {
    const loaded = this.load();
    if (!loaded?.model) return { status: "unavailable" };
    if (expectedRevision !== this.revision(loaded))
      return { status: "changed" };
    const content = loaded.model.jsonMode
      ? '只返回一个 JSON 对象：{"status":"ok"}。'
      : "只回复 OK。";
    const result = await completeText(
      loaded.model,
      [{ role: "user", content }],
      512,
    );
    const { elapsedMs } = result;
    if (!result.ok)
      return {
        status: "failed",
        elapsedMs,
        reason: result.reason,
        httpStatus: result.httpStatus,
      };
    if (loaded.model.jsonMode) {
      try {
        const value: unknown = JSON.parse(result.content);
        if (!object(value) || value.status !== "ok")
          return { status: "failed", elapsedMs, reason: "invalid_response" };
      } catch {
        return { status: "failed", elapsedMs, reason: "invalid_response" };
      }
    } else if (result.content.trim().toUpperCase() !== "OK") {
      return { status: "failed", elapsedMs, reason: "invalid_response" };
    }
    return { status: "ready", elapsedMs };
  }
}
