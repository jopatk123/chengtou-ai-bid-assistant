/** 清理任务列表中已成功记录的结果（FR-TSK-10）。 */
export interface DismissFinishedTasksResult {
  /** 已从任务列表清理的记录数。 */
  dismissed: number;
  /** 读取或写入失败、未能清理的项目数。 */
  skipped: number;
}

/** 导出任务日志的结果（FR-TSK-05）。 */
export interface ExportTaskLogsResult {
  status: "saved" | "cancelled";
  /** 用户选定的保存位置，仅写入成功时返回。 */
  path?: string;
}
