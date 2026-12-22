import { ipcMain } from "electron";
import type {
  AdoptFactDraftRequest,
  ClearPersonSelectionRequest,
  ConfirmFactSheetRequest,
  DeletePersonRequirementRequest,
  RunFactDraftRequest,
  SaveFactSheetRequest,
  SelectPersonRequest,
  VerifyFactItemsRequest,
} from "@chengtou/contracts";
import { confirmServicePeriod, readServicePeriod } from "./project-facts";
import {
  confirmFactSheet,
  readFactSheet,
  saveFactSheet,
  verifyFactItems,
} from "./fact-sheet";
import { readFactReferences } from "./fact-references";
import {
  clearPersonSelection,
  deletePersonRequirement,
  listPersonCandidates,
  readPersonSelection,
  savePersonRequirement,
  selectPerson,
} from "./person-selection";
import { adoptFactDraft } from "./fact-draft-adopt";
import type { FactDraftRunner } from "./fact-draft-runner";
import {
  forProject,
  listAcrossProjects,
  type IpcContext,
} from "../../infra/ipc/context";

/** 项目事实：服务期限、事实表核对与确认、人员要求与选择、AI 起草。 */
export function registerFactsIpc(deps: {
  ctx: IpcContext;
  libraryFile: string;
  factDraftRunner: FactDraftRunner;
}) {
  const { ctx, libraryFile, factDraftRunner } = deps;
  const project = forProject(ctx);

  ipcMain.handle(
    "facts.readServicePeriod",
    project((folder) => readServicePeriod(folder)),
  );
  ipcMain.handle(
    "facts.confirmServicePeriod",
    project((folder, reviewKey: string) => {
      confirmServicePeriod(folder, reviewKey);
    }),
  );
  ipcMain.handle(
    "facts.get",
    project((folder) => readFactSheet(folder)),
  );
  ipcMain.handle(
    "facts.readReferences",
    project((folder) => readFactReferences(folder)),
  );
  ipcMain.handle(
    "facts.save",
    project((folder, request: SaveFactSheetRequest) =>
      saveFactSheet(folder, request),
    ),
  );
  ipcMain.handle(
    "facts.confirm",
    project((folder, request: ConfirmFactSheetRequest) =>
      confirmFactSheet(folder, request),
    ),
  );
  ipcMain.handle(
    "facts.verify",
    project((folder, request: VerifyFactItemsRequest) =>
      verifyFactItems(folder, request),
    ),
  );
  ipcMain.handle(
    "facts.readPersonSelection",
    project((folder) => readPersonSelection(folder, libraryFile)),
  );
  ipcMain.handle(
    "facts.listPersonCandidates",
    project((folder, requirementId: string) =>
      listPersonCandidates(folder, libraryFile, requirementId),
    ),
  );
  ipcMain.handle(
    "facts.savePersonRequirement",
    project((folder, request: unknown) =>
      savePersonRequirement(folder, libraryFile, request),
    ),
  );
  ipcMain.handle(
    "facts.deletePersonRequirement",
    project((folder, request: DeletePersonRequirementRequest) =>
      deletePersonRequirement(folder, libraryFile, request),
    ),
  );
  ipcMain.handle(
    "facts.selectPerson",
    project((folder, request: SelectPersonRequest) =>
      selectPerson(folder, libraryFile, request),
    ),
  );
  ipcMain.handle(
    "facts.clearPersonSelection",
    project((folder, request: ClearPersonSelectionRequest) =>
      clearPersonSelection(folder, libraryFile, request),
    ),
  );
  ipcMain.handle(
    "facts.readDraft",
    project((folder) => factDraftRunner.read(folder)),
  );
  ipcMain.handle(
    "facts.runDraft",
    project((folder, request: RunFactDraftRequest) =>
      factDraftRunner.run(folder, request),
    ),
  );
  ipcMain.handle(
    "facts.cancelDraft",
    project((folder, runId: string) => factDraftRunner.cancel(folder, runId)),
  );
  ipcMain.handle("facts.listDraftTasks", (_, id?: string) =>
    listAcrossProjects(
      ctx,
      id,
      (folder, projectId) => factDraftRunner.list(folder, projectId),
      "无法读取项目的事实起草任务",
      (task) => task.startedAt,
    ),
  );
  ipcMain.handle(
    "facts.adoptDraft",
    project((folder, request: AdoptFactDraftRequest) =>
      adoptFactDraft(folder, request),
    ),
  );
}
