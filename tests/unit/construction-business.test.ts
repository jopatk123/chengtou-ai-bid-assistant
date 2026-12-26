import { expect, test } from "vitest";
import {
  applicabilityEvidence,
  type BusinessDraftSnapshot,
  type DraftExportWarning,
} from "@chengtou/contracts";
import { businessWarnings } from "../../apps/desktop/src/main/modules/business/full-book-snapshot";

function warningText(warning: DraftExportWarning) {
  return "message" in warning ? warning.message : "";
}

test("施工招标不接受联合体不依赖采购包", () => {
  const evidence = applicabilityEvidence([
    {
      name: "招标文件",
      role: "tender",
      blocks: [{ text: "本项目不接受联合体投标。" }],
    },
  ]);
  expect(evidence.consortium?.quote).toBe("本项目不接受联合体投标。");
});

test("施工标定稿预检不把品目号和商务条件表当阻断", () => {
  const business = {
    version: 1,
    blankSha256: "a",
    chapters: [{ id: "c1", startBlock: 0, endBlock: 1 }],
    fields: [
      {
        id: "f1",
        form_lot: "1",
        form_item: "【待复核】",
        name: "品目号",
        status: "filled",
      },
      {
        id: "biz-answer-0",
        form_index: 0,
        name: "商务答复",
        status: "pending",
        context: "采购包 | 品目号 | 商务条件 | 投标响应 | 是否偏离及说明 · ",
      },
    ],
    staleIds: [],
  } as BusinessDraftSnapshot;
  const service = businessWarnings(business, "service").map(warningText);
  expect(service.some((message) => message.includes("品目号"))).toBe(true);
  expect(service.some((message) => message.includes("商务条件响应表"))).toBe(
    true,
  );
  const construction = businessWarnings(business, "construction").map(
    warningText,
  );
  expect(construction.some((message) => message.includes("品目号"))).toBe(
    false,
  );
  expect(
    construction.some((message) => message.includes("商务条件响应表")),
  ).toBe(false);
});
