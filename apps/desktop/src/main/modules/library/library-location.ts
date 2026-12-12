/**
 * 资料库位置：跨项目共用一份，写作材料按计划引用从这里取知识分块。
 * 只在主进程启动时设置一次；未设置时按「没有资料库」处理。
 */
let configured: string | null = null;

export function configureLibraryPath(file: string | null): void {
  configured = file;
}

export function libraryPath(): string | null {
  return configured;
}
