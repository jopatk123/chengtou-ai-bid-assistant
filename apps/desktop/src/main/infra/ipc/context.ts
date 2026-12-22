import type { BrowserWindow, IpcMainInvokeEvent } from "electron";

/**
 * IPC 处理器按领域拆分后的共享上下文。
 * 领域文件只接收自己需要的依赖，不直接读取 app / userData。
 */
export interface IpcContext {
  /** 按项目编号取项目目录；编号无效时抛错。 */
  projectFolder(id: string): string;
  /** 发起调用的窗口；窗口已关闭时为 null。 */
  senderWindow(event: IpcMainInvokeEvent): BrowserWindow | null;
  /** 所有已登记项目的编号；省略项目编号的任务列表要遍历它们。 */
  listProjectIds(): string[];
}

/**
 * 项目相关接口的第一个参数几乎都是项目编号，业务函数要的却是目录。
 * 返回一个绑定上下文的包装器：`const project = forProject(ctx)`，
 * 然后 `ipcMain.handle("x.y", project((folder, …) => …))`。
 */
export function forProject(ctx: Pick<IpcContext, "projectFolder">) {
  return function wrap<A extends unknown[], R>(
    fn: (folder: string, ...args: A) => R,
  ): (event: IpcMainInvokeEvent, id: string, ...args: A) => R {
    return (_, id, ...args) => fn(ctx.projectFolder(id), ...args);
  };
}

/**
 * 任务中心一类的列表接口：给了项目编号就只读该项目；
 * 省略时汇总所有项目，单个项目读不出只记日志，不影响其他项目。
 */
export function listAcrossProjects<T>(
  ctx: Pick<IpcContext, "projectFolder" | "listProjectIds">,
  id: string | undefined,
  read: (folder: string, projectId: string) => T[],
  warn: string,
  order: (task: T) => string,
): T[] {
  if (id !== undefined) return read(ctx.projectFolder(id), id);
  return ctx
    .listProjectIds()
    .flatMap((projectId) => {
      try {
        return read(ctx.projectFolder(projectId), projectId);
      } catch {
        console.warn(warn, projectId);
        return [];
      }
    })
    .sort((a, b) => order(b).localeCompare(order(a)));
}

/** 不依赖项目目录的接口：直接透传给业务函数。 */
export function direct<A extends unknown[], R>(
  fn: (...args: A) => R,
): (event: IpcMainInvokeEvent, ...args: A) => R {
  return (_, ...args) => fn(...args);
}
