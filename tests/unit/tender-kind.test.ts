import { expect, test } from "vitest";
import {
  detectTenderKind,
  finalExportBlockers,
  periodGateMessage,
  periodNoun,
} from "@chengtou/contracts";

test("五里高新园类施工招标识别为施工标", () => {
  expect(
    detectTenderKind([
      "福建省房屋建筑和市政基础设施工程标准施工招标文件（2022年版）",
      "第八章 投标文件格式",
      "已标价工程量清单",
      "建筑工程施工总承包不低于贰级",
      "项目管理机构",
      "投标函附录",
    ]),
  ).toBe("construction");
});

test("福州海关类政府采购识别为服务标", () => {
  expect(
    detectTenderKind([
      "采购包1：海水上新型洞察感知技术服务",
      "品目号",
      "技术和服务要求",
      "商务条件响应表",
      "中小企业声明函（工程、服务）",
    ]),
  ).toBe("service");
});

test("没有标种信号时沿用服务标", () => {
  expect(detectTenderKind(["项目概述"])).toBe("service");
});

test("工期门闩文案按标种切换", () => {
  expect(periodNoun("construction")).toBe("工期");
  expect(periodGateMessage("construction")).toBe("请先确认当前工期。");
  expect(
    finalExportBlockers({ status: "fact_required" }, "construction"),
  ).toEqual(["请先确认当前工期。"]);
  expect(finalExportBlockers({ status: "fact_required" })).toEqual([
    "请先确认当前服务期限。",
  ]);
});
