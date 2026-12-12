import { randomBytes } from "node:crypto";
import {
  loadUserConfig,
  saveUserConfig,
  sectionRevision,
  type UserConfig,
} from "./user-config";

type Document = Record<string, unknown>;

export type ModelSettings<TPreferences> =
  | {
      status: "ready";
      revision: string;
      recovered: boolean;
      model: TPreferences;
    }
  | { status: "empty"; revision: string }
  | { status: "unreadable" };

export interface SaveModelSettings<TPreferences> {
  expectedRevision: string;
  model: TPreferences;
  /** 省略时只在同一服务沿用已保存的密钥。 */
  apiKey?: string;
}

export type SaveModelResult<TPreferences> =
  | {
      status: "saved";
      settings: Extract<ModelSettings<TPreferences>, { status: "ready" }>;
    }
  | {
      status:
        "changed" | "invalid" | "key_required" | "unreadable" | "write_failed";
    };

type Loaded<TModel> = UserConfig & { model?: TModel };

function object(value: unknown): value is Document {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 本机配置里的一段模型设置（架构 §12.2）：密钥只留在主进程，渲染层只拿到地址、
 * 模型名等偏好；保存按修订号做乐观并发，更换服务时须显式填写密钥。
 * 段落名、解析、投影和连接测试由各模型注入。
 */
export class ModelSettingsStore<
  TModel extends { baseUrl: string; apiKey: string },
  TPreferences,
  TTest,
> {
  private readonly secret = randomBytes(32);

  constructor(
    private readonly folder: string,
    private readonly section: string,
    private readonly parse: (value: unknown) => TModel | undefined,
    private readonly project: (model: TModel) => TPreferences,
    private readonly probe: (model: TModel) => Promise<TTest>,
  ) {}

  private load(): Loaded<TModel> | undefined {
    const config = loadUserConfig(
      this.folder,
      this.section,
      (document) =>
        document[this.section] === undefined ||
        this.parse(document[this.section]) !== undefined,
    );
    return (
      config && { ...config, model: this.parse(config.document[this.section]) }
    );
  }

  private revision(config: UserConfig): string {
    return sectionRevision(this.secret, config, config.document[this.section]);
  }

  read(): ModelSettings<TPreferences> {
    const loaded = this.load();
    if (!loaded) return { status: "unreadable" };
    const revision = this.revision(loaded);
    if (!loaded.model) return { status: "empty", revision };
    return {
      status: "ready",
      revision,
      recovered: loaded.recovered,
      model: this.project(loaded.model),
    };
  }

  /** 主进程专用：这个值不经过 IPC。 */
  activeModel(): TModel | undefined {
    return this.load()?.model;
  }

  select(expectedRevision: string) {
    const loaded = this.load();
    if (!loaded?.model) return { status: "model_unavailable" } as const;
    if (expectedRevision !== this.revision(loaded))
      return { status: "settings_changed" } as const;
    return { status: "ready", model: loaded.model } as const;
  }

  save(
    request: SaveModelSettings<TPreferences>,
  ): SaveModelResult<TPreferences> {
    const loaded = this.load();
    if (!loaded) return { status: "unreadable" };
    if (!object(request) || request.expectedRevision !== this.revision(loaded))
      return { status: "changed" };
    if (!object(request.model)) return { status: "invalid" };
    const apiKey =
      request.apiKey === undefined ? loaded.model?.apiKey : request.apiKey;
    const model = this.parse({ ...request.model, apiKey });
    if (!model) return { status: "invalid" };
    if (
      request.apiKey === undefined &&
      loaded.model &&
      new URL(model.baseUrl).origin !== new URL(loaded.model.baseUrl).origin
    )
      return { status: "key_required" };

    const previous = loaded.document[this.section];
    const document = {
      ...loaded.document,
      [this.section]: { ...(object(previous) ? previous : {}), ...model },
    };
    const saved = saveUserConfig(this.folder, loaded, document);
    if (!saved) return { status: "write_failed" };
    return {
      status: "saved",
      settings: {
        status: "ready",
        revision: this.revision(saved),
        recovered: false,
        model: this.project(model),
      },
    };
  }

  /** 连接测试不改配置：读到的修订与请求一致才发送。 */
  async test(expectedRevision: string) {
    const loaded = this.load();
    if (!loaded?.model) return { status: "unavailable" } as const;
    if (expectedRevision !== this.revision(loaded))
      return { status: "changed" } as const;
    return this.probe(loaded.model);
  }
}
