import { dialog, ipcMain, shell, type BrowserWindow } from "electron";
import {
  addLibraryAssets,
  deleteLibraryAsset,
  libraryAssetPath,
  listLibraryAssets,
} from "./assets";
import {
  deleteLibraryCertificate,
  listLibraryCertificates,
  saveLibraryCertificate,
} from "./certificates";
import {
  deleteLibraryEmployee,
  listLibraryEmployees,
  saveLibraryEmployee,
} from "./employees";
import { getLibraryProfile, saveLibraryProfile } from "./company-profile";
import {
  deleteKnowledgeDocument,
  getKnowledgeDocument,
  importKnowledgeDocuments,
  knowledgeDocumentPath,
  listKnowledgeDocuments,
  searchKnowledge,
} from "./knowledge";
import {
  addProjectKnowledgeReference,
  listProjectKnowledgeReferences,
  removeProjectKnowledgeReference,
} from "./knowledge-references";
import {
  deleteLibraryPerformance,
  listLibraryPerformances,
  saveLibraryPerformance,
} from "./performances";
import {
  copyLibraryStyleTemplate,
  deleteLibraryStyleTemplate,
  listLibraryStyleTemplates,
  previewLibraryStyleTemplate,
  saveLibraryStyleTemplate,
} from "./style-templates";
import { importStyleTemplateFromFile } from "./style-template-import";
import { direct, forProject } from "../../infra/ipc/context";

/** 资料库：企业信息、证件、人员、业绩、知识文档、样式模板，以及项目对知识条目的引用。 */
export function registerLibraryIpc(deps: {
  libraryFile: string;
  projectFolder(id: string): string;
  /** 资料条目被哪些项目引用；删除前由界面提示。 */
  knowledgeUsage(documentId: unknown): unknown;
  senderWindow(event: Electron.IpcMainInvokeEvent): BrowserWindow | null;
}) {
  const { libraryFile, knowledgeUsage, senderWindow } = deps;
  const project = forProject(deps);
  /** 弹出文件选择框；窗口已关闭或用户取消时返回 null。 */
  async function pickFiles(
    event: Electron.IpcMainInvokeEvent,
    options: Electron.OpenDialogOptions,
    errorMessage: string,
  ): Promise<string[] | null> {
    const owner = senderWindow(event);
    if (!owner) throw new Error(errorMessage);
    const { canceled, filePaths } = await dialog.showOpenDialog(owner, options);
    return canceled || !filePaths.length ? null : filePaths;
  }

  ipcMain.handle(
    "library.getProfile",
    direct(() => getLibraryProfile(libraryFile)),
  );
  ipcMain.handle("library.saveProfile", (_, request: unknown) =>
    saveLibraryProfile(libraryFile, request),
  );
  ipcMain.handle(
    "library.listCertificates",
    direct(() => listLibraryCertificates(libraryFile)),
  );
  ipcMain.handle("library.saveCertificate", (_, request: unknown) =>
    saveLibraryCertificate(libraryFile, request),
  );
  ipcMain.handle("library.deleteCertificate", (_, certificateId: unknown) =>
    deleteLibraryCertificate(libraryFile, certificateId),
  );
  ipcMain.handle(
    "library.listEmployees",
    direct(() => listLibraryEmployees(libraryFile)),
  );
  ipcMain.handle("library.saveEmployee", (_, request: unknown) =>
    saveLibraryEmployee(libraryFile, request),
  );
  ipcMain.handle("library.deleteEmployee", (_, employeeId: unknown) =>
    deleteLibraryEmployee(libraryFile, employeeId),
  );
  ipcMain.handle(
    "library.listPerformances",
    direct(() => listLibraryPerformances(libraryFile)),
  );
  ipcMain.handle("library.savePerformance", (_, request: unknown) =>
    saveLibraryPerformance(libraryFile, request),
  );
  ipcMain.handle("library.deletePerformance", (_, performanceId: unknown) =>
    deleteLibraryPerformance(libraryFile, performanceId),
  );
  ipcMain.handle(
    "library.listAssets",
    direct(() => listLibraryAssets(libraryFile)),
  );
  ipcMain.handle("library.addAsset", async (event, request: unknown) => {
    const paths = await pickFiles(
      event,
      {
        title: "导入证件图片",
        properties: ["openFile", "multiSelections"],
        filters: [
          {
            name: "图片与证明文件",
            extensions: ["jpg", "jpeg", "png", "webp", "pdf"],
          },
        ],
      },
      "资料库窗口已关闭",
    );
    if (!paths) return { status: "cancelled" };
    const body = typeof request === "object" && request !== null ? request : {};
    return addLibraryAssets(libraryFile, { ...body, paths });
  });
  ipcMain.handle("library.deleteAsset", (_, assetId: unknown) =>
    deleteLibraryAsset(libraryFile, assetId),
  );
  ipcMain.handle("library.openAsset", async (_, assetId: unknown) => {
    const path = libraryAssetPath(libraryFile, assetId);
    if (!path) throw new Error("图片不存在");
    await shell.openPath(path);
  });
  ipcMain.handle(
    "library.listKnowledge",
    direct(() => listKnowledgeDocuments(libraryFile)),
  );
  ipcMain.handle("library.searchKnowledge", (_, request: unknown) =>
    searchKnowledge(libraryFile, request),
  );
  ipcMain.handle("library.getKnowledge", (_, documentId: unknown) =>
    getKnowledgeDocument(libraryFile, documentId),
  );
  ipcMain.handle("library.importKnowledge", async (event, request: unknown) => {
    const paths = await pickFiles(
      event,
      {
        title: "导入知识库文档",
        properties: ["openFile", "multiSelections"],
        filters: [{ name: "知识库文档", extensions: ["docx", "md", "txt"] }],
      },
      "资料库窗口已关闭",
    );
    if (!paths) return { status: "cancelled" };
    return importKnowledgeDocuments(libraryFile, request, paths);
  });
  ipcMain.handle("library.knowledgeUsage", (_, documentId: unknown) =>
    knowledgeUsage(documentId),
  );
  ipcMain.handle("library.deleteKnowledge", (_, documentId: unknown) =>
    deleteKnowledgeDocument(libraryFile, documentId),
  );
  ipcMain.handle("library.openKnowledge", async (_, documentId: unknown) => {
    const path = knowledgeDocumentPath(libraryFile, documentId);
    if (!path) throw new Error("知识文档不存在");
    if (await shell.openPath(path)) throw new Error("无法打开知识原件");
  });
  ipcMain.handle(
    "library.listProjectKnowledge",
    project((folder) => listProjectKnowledgeReferences(folder, libraryFile)),
  );
  ipcMain.handle(
    "library.addProjectKnowledge",
    project((folder, documentId: unknown) =>
      addProjectKnowledgeReference(folder, libraryFile, documentId),
    ),
  );
  ipcMain.handle(
    "library.removeProjectKnowledge",
    project((folder, documentId: unknown) =>
      removeProjectKnowledgeReference(folder, documentId),
    ),
  );
  ipcMain.handle(
    "library.listStyles",
    direct(() => listLibraryStyleTemplates(libraryFile)),
  );
  ipcMain.handle("library.importStyle", async (event) => {
    const paths = await pickFiles(
      event,
      {
        title: "从 Word 文件导入样式",
        properties: ["openFile"],
        filters: [{ name: "Word 文档", extensions: ["docx"] }],
      },
      "资料库窗口已关闭",
    );
    if (!paths) return { status: "canceled" };
    return importStyleTemplateFromFile(paths[0]);
  });
  ipcMain.handle("library.saveStyle", (_, request: unknown) =>
    saveLibraryStyleTemplate(libraryFile, request),
  );
  ipcMain.handle("library.copyStyle", (_, styleId: unknown) =>
    copyLibraryStyleTemplate(libraryFile, styleId),
  );
  ipcMain.handle("library.deleteStyle", (_, styleId: unknown) =>
    deleteLibraryStyleTemplate(libraryFile, styleId),
  );
  ipcMain.handle("library.previewStyle", async (_, styleId: unknown) => {
    const result = await previewLibraryStyleTemplate(libraryFile, styleId);
    if (result.status !== "ready") return result;
    // 预览是本机生成的 DOCX，交给系统默认的办公软件打开。
    return (await shell.openPath(result.path)) === ""
      ? result
      : { status: "open_failed", path: result.path };
  });
}
