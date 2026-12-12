import type { RegenerateAssetRequest } from "@chengtou/contracts";
import { imageResultMessage } from "./imageTasks";

export type AssetAction =
  | { kind: "open" | "replace" | "delete" | "render" }
  | { kind: "image"; request: RegenerateAssetRequest };

export async function performAssetAction(
  projectId: string,
  id: string,
  action: AssetAction,
) {
  const api = window.projects;
  switch (action.kind) {
    case "open":
      await api.openAsset(projectId, id);
      return "";
    case "replace": {
      const result = await api.replaceAsset(projectId, id);
      if (result.status === "invalid")
        return {
          malformed: "无法读取所选文件。",
          too_large: "图片不能超过 20 MB。",
          unsupported_file: "无法识别图片格式。",
        }[result.reason];
      if (result.status === "not_found") return "资源已删除。";
      return result.status === "replaced" ? "已替换图片。" : "";
    }
    case "delete": {
      const result = await api.deleteAsset(projectId, id);
      return result.status === "referenced"
        ? `当前正文仍有 ${result.references} 处引用，请先编辑正文移除配图。`
        : "";
    }
    case "render": {
      const result = await api.generateAsset(projectId, id);
      if (result.status === "failed") return result.reason;
      if (result.status === "generated") return "本地渲染完成。";
      if (result.status === "busy") return "正在本地渲染。";
      return "配图已变化或不可用，请重新核对。";
    }
    case "image":
      return imageResultMessage(
        await api.regenerateAsset(projectId, id, action.request),
      );
  }
}
