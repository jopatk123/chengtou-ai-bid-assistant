/**
 * Open XML 助手的线协议与动作返回值。
 * 助手是独立进程，一次只跑一个任务；请求里的路径都是项目相对路径。
 * 这里只描述主进程需要校验和消费的字段，助手侧的 .NET 实现以这些类型为准。
 */

export const OPENXML_PROTOCOL_VERSION = 1;

/** 主进程发给助手的行：`{"v":1,"type":"run","job":"<id>"}`。 */
export interface OpenXmlRunCommand {
  v: typeof OPENXML_PROTOCOL_VERSION;
  type: "run";
  job: string;
}

/** 助手回报的行：`{"v":1,"type":"done","job":"<id>","ok":true}`。 */
export interface OpenXmlDoneMessage {
  v: number;
  type: "done";
  job: string;
  ok: boolean;
  errorKind?: string | null;
}

/** 助手启动后的就绪行，客户端可据此确认进程活着。 */
export interface OpenXmlReadyMessage {
  v: number;
  type: "ready";
  protocol: number;
  runtime: string;
  version: string;
}

export type OpenXmlErrorKind = "environment" | "business";

export interface OpenXmlJobError {
  kind: OpenXmlErrorKind;
  code: string;
  message: string;
}

/** 环境问题单独一类，界面据此提示检查文件与运行时。 */
export const OPENXML_ERROR_CODES = {
  environment: "OPENXML_ENVIRONMENT",
  jobFailed: "OPENXML_JOB_FAILED",
} as const;

/** `result.json` 的结构；`data` 的形状由动作决定。 */
export interface OpenXmlResultFile<T> {
  v: number;
  job: string;
  ok: boolean;
  action: string;
  data: T | null;
  error: OpenXmlJobError | null;
}

export type OpenXmlOutcome<T> =
  { ok: true; data: T } | { ok: false; error: OpenXmlJobError };

export interface OpenXmlPing {
  version: string;
  protocol: number;
  runtime: string;
  os: string;
  architecture: string;
  workspace: string;
}

/** DOCX 的块：按 WordprocessingML 正文直接子元素计，0 基，供 M2 定位章节块区间。 */
export interface OpenXmlBlock {
  index: number;
  kind: "paragraph" | "table";
  style?: string | null;
  level?: number | null;
  text: string;
  characters?: number;
  rows?: number;
  cells?: number;
}

export interface OpenXmlListBlocks {
  path: string;
  count: number;
  blocks: OpenXmlBlock[];
}

export interface OpenXmlExtractRange {
  path: string;
  output: string;
  start: number;
  end: number;
}

export interface OpenXmlWriteText {
  path: string;
  index: number;
  characters: number;
}

/** 安装包里的助手版本记录。 */
export interface OpenXmlManifest {
  target: string;
  rid: string;
  binary: string;
  sha256: string;
  sizeBytes: number;
  builtAt: string;
  commit: string;
  dotnet: string;
  protocol: number;
}
