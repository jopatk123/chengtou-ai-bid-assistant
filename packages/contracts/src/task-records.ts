/** 清理任务列表中已成功记录的结果（FR-TSK-10）。 */
export interface DismissFinishedTasksResult {
  /** 已从任务列表清理的记录数。 */
  dismissed: number;
  /** 读取或写入失败、未能清理的项目数。 */
  skipped: number;
}
