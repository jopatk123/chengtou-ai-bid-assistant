/** 一次模型调用或生成运行的状态；各运行记录表的取值相同。 */
export type ModelRunStatus =
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted"
  | "input_changed";
