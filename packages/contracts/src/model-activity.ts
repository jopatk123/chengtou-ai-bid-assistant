/** 仅在任务运行期间提供，不写入项目、历史记录或日志。 */
export interface ModelActivity {
  id: number;
  title: string;
  model: string;
  startedAt: number;
  phase: "waiting" | "thinking" | "writing" | "request" | "download" | "output";
  text: string;
  size?: string;
  tender?: { progress: string; calls: number; verified: number };
}
