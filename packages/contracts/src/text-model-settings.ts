export interface TextModelPreferences {
  baseUrl: string;
  model: string;
  jsonMode: boolean;
  timeoutMs: number;
}

export type TextModelSettings =
  | {
      status: "ready";
      revision: string;
      recovered: boolean;
      model: TextModelPreferences;
    }
  | { status: "empty"; revision: string }
  | { status: "unreadable" };

export interface SaveTextModelSettings {
  expectedRevision: string;
  model: TextModelPreferences;
  /** If omitted, reuse the current key only for the same origin. */
  apiKey?: string;
}

export type SaveTextModelResult =
  | {
      status: "saved";
      settings: Extract<TextModelSettings, { status: "ready" }>;
    }
  | {
      status:
        "changed" | "invalid" | "key_required" | "unreadable" | "write_failed";
    };

export type TextModelFailure =
  | "invalid_configuration"
  | "cancelled"
  | "timeout"
  | "network"
  | "http"
  | "response_limit"
  | "invalid_response"
  | "incomplete";

export type TextModelTestResult =
  | { status: "ready"; elapsedMs: number }
  | { status: "unavailable" | "changed" }
  | {
      status: "failed";
      elapsedMs: number;
      reason: TextModelFailure;
      httpStatus?: number;
    };

export interface SettingsBridge {
  readTextModel(): Promise<TextModelSettings>;
  saveTextModel(request: SaveTextModelSettings): Promise<SaveTextModelResult>;
  testTextModel(expectedRevision: string): Promise<TextModelTestResult>;
}
