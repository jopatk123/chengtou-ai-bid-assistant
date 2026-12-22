import { ipcMain } from "electron";
import type {
  AnalysisRunVersion,
  EditableFieldKey,
  ManualConclusionRequest,
  ProjectInfoEdit,
  ReviewFinding,
} from "@chengtou/contracts";
import type { AnalysisFieldEdit } from "@chengtou/contracts";
import {
  editAnalysisFields,
  editProjectInfo,
  saveManualConclusion,
} from "./analysis-results";
import {
  projectOverview,
  runProjectOverview,
} from "../project/project-overview";
import {
  responseRequirements,
  runResponseRequirements,
} from "../../response-requirements";
import { purchaser, runPurchaser } from "./purchaser";
import { delivery, runDelivery } from "../../delivery";
import {
  technicalScores,
  runTechnicalScores,
} from "../outline/technical-scores";
import { projectInfo, runProjectInfo } from "../project/project-info";
import type { TenderAgent } from "./report";
import { forProject, type IpcContext } from "../../infra/ipc/context";

/** 招标解析：各解析项的读取与重跑、人工修正、采购人，以及招标智能体。 */
export function registerAnalysisIpc(deps: {
  ctx: IpcContext;
  tenderAgent: TenderAgent;
}) {
  const { ctx } = deps;
  const project = forProject(ctx);

  ipcMain.handle(
    "analysis.editFields",
    project((folder, key: EditableFieldKey, edit: AnalysisFieldEdit) =>
      editAnalysisFields(folder, key, edit),
    ),
  );
  ipcMain.handle(
    "analysis.editProjectInfo",
    project((folder, edit: ProjectInfoEdit) => editProjectInfo(folder, edit)),
  );
  ipcMain.handle(
    "analysis.saveManualConclusion",
    project((folder, request: ManualConclusionRequest) =>
      saveManualConclusion(folder, request),
    ),
  );
  ipcMain.handle(
    "analysis.projectOverview",
    project((folder) => projectOverview(folder)),
  );
  ipcMain.handle(
    "analysis.runProjectOverview",
    project((folder, version: AnalysisRunVersion) =>
      runProjectOverview(folder, version),
    ),
  );
  ipcMain.handle(
    "analysis.responseRequirements",
    project((folder) => responseRequirements(folder)),
  );
  ipcMain.handle(
    "analysis.runResponseRequirements",
    project((folder, version: AnalysisRunVersion) =>
      runResponseRequirements(folder, version),
    ),
  );
  ipcMain.handle(
    "analysis.purchaser",
    project((folder) => purchaser(folder)),
  );
  ipcMain.handle(
    "analysis.runPurchaser",
    project((folder, version: AnalysisRunVersion) =>
      runPurchaser(folder, version),
    ),
  );
  ipcMain.handle(
    "analysis.delivery",
    project((folder) => delivery(folder)),
  );
  ipcMain.handle(
    "analysis.runDelivery",
    project((folder, version: AnalysisRunVersion) =>
      runDelivery(folder, version),
    ),
  );
  ipcMain.handle(
    "analysis.technicalScores",
    project((folder) => technicalScores(folder)),
  );
  ipcMain.handle(
    "analysis.runTechnicalScores",
    project((folder, version: AnalysisRunVersion) =>
      runTechnicalScores(folder, version),
    ),
  );
  ipcMain.handle(
    "analysis.projectInfo",
    project((folder) => projectInfo(folder)),
  );
  ipcMain.handle(
    "analysis.runProjectInfo",
    project((folder, version: AnalysisRunVersion) =>
      runProjectInfo(folder, version),
    ),
  );
  ipcMain.handle(
    "analysis.tenderState",
    project((folder, scope: number) => deps.tenderAgent.state(folder, scope)),
  );
  ipcMain.handle(
    "analysis.runTenderAgent",
    project((folder, scope: number, revision: string) =>
      deps.tenderAgent.run(folder, scope, revision),
    ),
  );
  ipcMain.handle(
    "analysis.cancelTenderAgent",
    project((folder, scope: number) => deps.tenderAgent.cancel(folder, scope)),
  );
  ipcMain.handle(
    "analysis.reviewTenderFinding",
    project((folder, request: ReviewFinding) =>
      deps.tenderAgent.review(folder, request),
    ),
  );
}
