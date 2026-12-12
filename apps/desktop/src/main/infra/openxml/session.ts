import { OpenXmlService } from "./service";

/**
 * 助手会话的项目边界（架构 §10.1）。
 *
 * 应用同一时刻只有一个活动项目（ADR-012），因此会话也只保留一个：打开新项目时
 * 关掉上一个项目的助手进程，下次任务用新工作区懒启动。真正 spawn 发生在第一次
 * `runJob`，打开项目本身不会多起一个进程。
 */

interface Session {
  folder: string;
  service: OpenXmlService | null;
}

let session: Session | null = null;

/** 打开或切换项目时调用；同一个文件夹重复打开不做任何事。 */
export function activateOpenXmlProject(folder: string): void {
  if (session?.folder === folder) return;
  if (session?.service) void session.service.close();
  session = { folder, service: null };
}

/** 取当前项目的助手；没有活动项目时为 null，调用方据此跳过或提示。 */
export function openXmlService(): OpenXmlService | null {
  if (!session) return null;
  session.service ??= new OpenXmlService(session.folder);
  return session.service;
}

/** 关闭项目或退出应用时调用。进程 kill 是同步的，不等任务结束。 */
export async function closeOpenXml(): Promise<void> {
  const current = session;
  session = null;
  await current?.service?.close();
}
