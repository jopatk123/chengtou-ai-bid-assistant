import { BrowserWindow, dialog, ipcMain } from "electron";
import type {
  RunTemplateClassifyRequest,
  TemplateExtractOptions,
  TemplateFieldPatch,
} from "@chengtou/contracts";
import { rescanTemplateFields } from "./template-field-store";
import {
  confirmTemplate,
  mergeTemplateFields,
  previewTemplateChapter,
  reopenTemplate,
  setTemplateFieldNa,
  splitTemplateField,
  updateTemplateField,
} from "./template-field-edit";
import { readTemplateSummary } from "./template-read";
import { importTemplateDraft } from "./template-import";
import { extractTemplateFromTender } from "./template-extract";
import { locateFormatHeading } from "./template-locate";
import type { TemplateClassifyRunner } from "./template-classify-runner";
import type { TextModelSettingsStore } from "../../infra/config/text-model-settings";
import type { liveText } from "../../infra/ai/live-models";
import { forProject, type IpcContext } from "../../infra/ipc/context";

/** 投标模板：字段扫描与编辑、AI 分类、从招标件提取格式章、导入商务底稿。 */
export function registerTemplateIpc(deps: {
  ctx: IpcContext;
  textModelSettings: TextModelSettingsStore;
  liveText: typeof liveText;
  templateClassify: TemplateClassifyRunner;
}) {
  const { ctx, textModelSettings } = deps;
  const project = forProject(ctx);

  ipcMain.handle(
    "template.scanFields",
    project((folder) => rescanTemplateFields(folder)),
  );
  ipcMain.handle(
    "template.updateField",
    project((folder, fieldId: string, patch: TemplateFieldPatch) =>
      updateTemplateField(folder, fieldId, patch),
    ),
  );
  ipcMain.handle(
    "template.mergeFields",
    project((folder, fieldIds: string[], name: string) =>
      mergeTemplateFields(folder, fieldIds, name),
    ),
  );
  ipcMain.handle(
    "template.splitField",
    project((folder, fieldId: string, parts: string[]) =>
      splitTemplateField(folder, fieldId, parts),
    ),
  );
  ipcMain.handle(
    "template.setFieldNa",
    project((folder, fieldId: string | string[], reason: string | null) =>
      setTemplateFieldNa(folder, fieldId, reason),
    ),
  );
  ipcMain.handle(
    "template.confirm",
    project((folder) => confirmTemplate(folder)),
  );
  ipcMain.handle(
    "template.reopen",
    project((folder) => reopenTemplate(folder)),
  );
  ipcMain.handle(
    "template.previewChapter",
    project((folder, chapterId: string) =>
      previewTemplateChapter(folder, chapterId),
    ),
  );
  ipcMain.handle(
    "template.readClassify",
    project((folder) => deps.templateClassify.read(folder)),
  );
  ipcMain.handle(
    "template.readClassifyMaterial",
    project((folder) => deps.templateClassify.material(folder)),
  );
  ipcMain.handle(
    "template.runClassify",
    project((folder, request: RunTemplateClassifyRequest) =>
      deps.templateClassify.run(folder, request),
    ),
  );
  ipcMain.handle(
    "template.cancelClassify",
    project((folder, runId: string) =>
      deps.templateClassify.cancel(folder, runId),
    ),
  );
  ipcMain.handle(
    "template.get",
    project((folder) => readTemplateSummary(folder)),
  );
  ipcMain.handle("template.importDraft", async (event, id: string) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (!owner) return { status: "cancelled" };
    const { canceled, filePaths } = await dialog.showOpenDialog(owner, {
      title: "选择商务底稿",
      properties: ["openFile"],
      filters: [{ name: "Word 文档", extensions: ["docx"] }],
    });
    if (canceled || !filePaths.length) return { status: "cancelled" };
    try {
      const template = await importTemplateDraft(
        ctx.projectFolder(id),
        filePaths[0],
      );
      return { status: "imported", template };
    } catch (error) {
      // 选择文件本身失败（损坏、加密、无文字层）要让界面看到原因，而不是静默取消。
      return { status: "invalid", message: (error as Error).message };
    }
  });
  ipcMain.handle(
    "template.extractFromTender",
    project(async (folder, options?: TemplateExtractOptions) => {
      if (!options?.locateRevision)
        return extractTemplateFromTender(folder, options);
      const selected = textModelSettings.select(options.locateRevision);
      if (selected.status !== "ready")
        return { status: "invalid", message: "请先配置文本模型。" };
      return extractTemplateFromTender(folder, options, (blocks) =>
        locateFormatHeading(
          blocks,
          selected.model,
          deps.liveText("定位投标格式"),
        ),
      );
    }),
  );
}
