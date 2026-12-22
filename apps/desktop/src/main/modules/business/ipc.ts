import { BrowserWindow, dialog, ipcMain, shell } from "electron";
import { readFile as readWorkbook } from "node:fs/promises";
import { relative } from "node:path";
import type {
  PricingDeclaredInput,
  PricingItemInput,
  RunBusinessFillRequest,
} from "@chengtou/contracts";
import type { RunRuleTableDraftRequest } from "@chengtou/contracts";
import type { UpdateRuleTableCellInput } from "@chengtou/contracts";
import { extractXlsxBlocks } from "../../infra/content/xlsx-blocks";
import { withProject } from "../../infra/db/project-transaction";
import {
  resolveBusinessAuthorities,
  reviewBusinessField,
  setBusinessFieldNa,
  setBusinessFieldValue,
} from "./business-fill";
import {
  appendPricingItems,
  confirmPricing,
  deletePricingItem,
  readPricing,
  savePricingItem,
  setPricingDeclared,
} from "./business-pricing";
import {
  buildRuleTables,
  confirmRuleTables,
  readRuleTableDraftMaterial,
  readRuleTables,
  reviewRuleTable,
  updateRuleTableCell,
} from "./business-rule-tables";
import { buildBusinessFilledDraft } from "./business-fill-docx";
import { businessDeliveryPath } from "../export/draft-delivery";
import type { BusinessFillRunner } from "./business-fill-runner";
import type { RuleTableDraftRunner } from "./business-rule-table-runner";
import { forProject, type IpcContext } from "../../infra/ipc/context";

/** 商务标：模板字段回填、报价清单、规则表与回填底稿导出。 */
export function registerBusinessIpc(deps: {
  ctx: IpcContext;
  businessFill: BusinessFillRunner;
  ruleTableDraft: RuleTableDraftRunner;
}) {
  const { ctx, businessFill, ruleTableDraft } = deps;
  const project = forProject(ctx);

  ipcMain.handle(
    "business.readFill",
    project((folder) => businessFill.read(folder)),
  );
  ipcMain.handle(
    "business.readFillMaterial",
    project((folder) => businessFill.material(folder)),
  );
  ipcMain.handle(
    "business.resolveAuthorities",
    project((folder) => {
      withProject(folder, (db) => resolveBusinessAuthorities(folder, db));
      return businessFill.read(folder);
    }),
  );
  ipcMain.handle(
    "business.runFill",
    project((folder, request: RunBusinessFillRequest) =>
      businessFill.run(folder, request),
    ),
  );
  ipcMain.handle(
    "business.cancelFill",
    project((folder, runId: string) => businessFill.cancel(folder, runId)),
  );
  ipcMain.handle(
    "business.setFieldValue",
    project((folder, fieldId: string, value: string | null) =>
      setBusinessFieldValue(folder, fieldId, value),
    ),
  );
  ipcMain.handle(
    "business.setFieldNa",
    project((folder, fieldId: string, reason: string | null) =>
      setBusinessFieldNa(folder, fieldId, reason),
    ),
  );
  ipcMain.handle(
    "business.reviewField",
    project((folder, fieldId: string) => reviewBusinessField(folder, fieldId)),
  );
  ipcMain.handle(
    "business.readPricing",
    project((folder) => readPricing(folder)),
  );
  ipcMain.handle("business.pickPricingWorkbook", async (event) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (!owner) return null;
    const { canceled, filePaths } = await dialog.showOpenDialog(owner, {
      title: "选择报价清单",
      properties: ["openFile"],
      filters: [{ name: "Excel", extensions: ["xlsx"] }],
    });
    if (canceled || !filePaths.length) return null;
    return extractXlsxBlocks(await readWorkbook(filePaths[0]));
  });
  ipcMain.handle(
    "business.appendPricingItems",
    project((folder, items: PricingItemInput[]) =>
      appendPricingItems(folder, items),
    ),
  );
  ipcMain.handle(
    "business.savePricingItem",
    project((folder, input: PricingItemInput) =>
      savePricingItem(folder, input),
    ),
  );
  ipcMain.handle(
    "business.deletePricingItem",
    project((folder, itemId: string) => deletePricingItem(folder, itemId)),
  );
  ipcMain.handle(
    "business.setPricingDeclared",
    project((folder, input: PricingDeclaredInput) =>
      setPricingDeclared(folder, input),
    ),
  );
  ipcMain.handle(
    "business.confirmPricing",
    project((folder) => confirmPricing(folder)),
  );
  ipcMain.handle(
    "business.readRuleTables",
    project((folder) => readRuleTables(folder)),
  );
  ipcMain.handle(
    "business.buildRuleTables",
    project((folder) => buildRuleTables(folder)),
  );
  ipcMain.handle(
    "business.updateRuleTableCell",
    project((folder, input: UpdateRuleTableCellInput) =>
      updateRuleTableCell(folder, input),
    ),
  );
  ipcMain.handle(
    "business.confirmRuleTables",
    project((folder) => confirmRuleTables(folder)),
  );
  ipcMain.handle(
    "business.reviewRuleTable",
    project((folder, tableId: string) => reviewRuleTable(folder, tableId)),
  );
  ipcMain.handle(
    "business.readRuleTableDraftMaterial",
    project((folder) => readRuleTableDraftMaterial(folder)),
  );
  ipcMain.handle(
    "business.runRuleTableDraft",
    project((folder, request: RunRuleTableDraftRequest) =>
      ruleTableDraft.run(folder, request),
    ),
  );
  ipcMain.handle(
    "business.buildFilledDraft",
    project(async (folder) => {
      const draft = await buildBusinessFilledDraft(folder);
      return {
        ...draft,
        path: relative(folder, await businessDeliveryPath(folder)),
      };
    }),
  );
  ipcMain.handle(
    "business.openFilledDraft",
    project(
      async (folder) =>
        (await shell.openPath(await businessDeliveryPath(folder))) === "",
    ),
  );
}
