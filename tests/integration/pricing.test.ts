import { confirmedConstructionItems } from "../../apps/desktop/src/main/modules/business/construction-boq";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import {
  appendPricingItems,
  confirmPricing,
  deletePricingItem,
  readPricing,
  savePricingItem,
  setPricingDeclared,
} from "../../apps/desktop/src/main/modules/business/business-pricing";

function setup() {
  const root = mkdtempSync(join(tmpdir(), "bid-pricing-"));
  const store = new ProjectStore(root);
  const { id } = store.create("报价测试", undefined, "business");
  return {
    folder: join(root, id),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

test("新项目库迁移到报价表，初始状态无分项且不可确认", () => {
  const project = setup();
  try {
    const db = new DatabaseSync(join(project.folder, "project.db"), {
      readOnly: true,
    });
    try {
      // 后续迁移只增版本号，报价表从 51 起存在。
      expect(
        Number(
          (db.prepare("PRAGMA user_version").get() as { user_version: number })
            .user_version,
        ),
      ).toBeGreaterThanOrEqual(51);
    } finally {
      db.close();
    }
    const state = readPricing(project.folder);
    expect(state.items).toEqual([]);
    expect(state.summary).toMatchObject({
      totalFen: 0,
      totalCn: "零元整",
      currency: "CNY",
      declaredTotalFen: null,
      declaredTotalCn: null,
      confirmedByUser: false,
    });
    expect(state.issues.map((item) => item.kind)).toEqual(["empty_items"]);
    expect(state.canConfirm).toBe(false);
    expect(() => confirmPricing(project.folder)).toThrow(/还没有报价分项/);
  } finally {
    project.cleanup();
  }
});

test("分项金额由程序按十进制算，合计与大写同步重算", () => {
  const project = setup();
  try {
    const first = savePricingItem(project.folder, {
      name: "土石方",
      spec: "一类",
      unit: "立方米",
      quantity: "12.5",
      unitPrice: "8",
    });
    expect(first.items[0]).toMatchObject({
      name: "土石方",
      quantity: "12.5",
      unitPrice: "8",
      amountFen: 10000,
      sortOrder: 1,
      source: "user",
    });
    expect(first.summary.totalFen).toBe(10000);
    expect(first.summary.totalCn).toBe("壹佰元整");

    const second = savePricingItem(project.folder, {
      name: "运输",
      quantity: "3",
      unitPrice: "1.005",
    });
    expect(second.items).toHaveLength(2);
    expect(second.items[1].amountFen).toBe(302);
    expect(second.summary.totalFen).toBe(10302);
    expect(second.summary.totalCn).toBe("壹佰零叁元零贰分");

    const edited = savePricingItem(project.folder, {
      id: second.items[1].id,
      name: "运输（含装卸）",
      quantity: "2",
      unitPrice: "1.005",
    });
    expect(edited.items).toHaveLength(2);
    expect(edited.items[1]).toMatchObject({
      name: "运输（含装卸）",
      amountFen: 201,
      sortOrder: 2,
    });
    expect(edited.summary.totalFen).toBe(10201);
    expect(edited.summary.totalCn).toBe("壹佰零贰元零壹分");

    const deleted = deletePricingItem(project.folder, edited.items[1].id);
    expect(deleted.items).toHaveLength(1);
    expect(deleted.summary.totalFen).toBe(10000);
    expect(readPricing(project.folder).summary.totalFen).toBe(10000);
  } finally {
    project.cleanup();
  }
});

test("申报总价差额与大写不一致都阻止确认，一致后才可确认", () => {
  const project = setup();
  try {
    savePricingItem(project.folder, {
      name: "主材",
      quantity: "2",
      unitPrice: "50",
    });
    const mismatch = setPricingDeclared(project.folder, {
      declaredTotal: "99",
      declaredTotalCn: "贰佰元整",
      taxNote: "含税",
    });
    expect(mismatch.summary).toMatchObject({
      totalFen: 10000,
      declaredTotalFen: 9900,
      taxNote: "含税",
    });
    expect(mismatch.issues.map((item) => item.kind)).toEqual([
      "declared_total_mismatch",
      "declared_cn_mismatch",
    ]);
    expect(mismatch.issues[0].differenceFen).toBe(-100);
    expect(() => confirmPricing(project.folder)).toThrow(/相差/);

    const half = setPricingDeclared(project.folder, {
      declaredTotal: "100",
      declaredTotalCn: "贰佰元整",
    });
    expect(half.issues.map((item) => item.kind)).toEqual([
      "declared_cn_mismatch",
    ]);
    expect(() => confirmPricing(project.folder)).toThrow(/大写金额/);

    const ready = setPricingDeclared(project.folder, {
      declaredTotalCn: "人民币壹佰圆正",
    });
    expect(ready.canConfirm).toBe(true);
    expect(ready.issues).toEqual([]);
    const confirmed = confirmPricing(project.folder);
    expect(confirmed.summary.confirmedByUser).toBe(true);

    // 任何分项改动都会撤销确认，不留下过期的已确认报价。
    const changed = savePricingItem(project.folder, {
      id: confirmed.items[0].id,
      name: "主材",
      quantity: "3",
      unitPrice: "50",
    });
    expect(changed.summary.confirmedByUser).toBe(false);
    expect(changed.summary.totalFen).toBe(15000);
    expect(changed.issues.map((item) => item.kind)).toEqual([
      "declared_total_mismatch",
      "declared_cn_mismatch",
    ]);
  } finally {
    project.cleanup();
  }
});

test("数量或单价非法、只填一半时给出可定位的问题", () => {
  const project = setup();
  try {
    const state = savePricingItem(project.folder, {
      name: "安装",
      quantity: "abc",
      unitPrice: "10",
    });
    expect(state.items[0].amountFen).toBeNull();
    const kinds = state.issues.map((item) => item.kind);
    expect(kinds).toContain("invalid_quantity");
    expect(kinds).toContain("missing_amount");
    expect(
      state.issues.find((item) => item.kind === "invalid_quantity")?.fieldId,
    ).toBe(state.items[0].id);

    const partial = savePricingItem(project.folder, {
      id: state.items[0].id,
      name: "安装",
      quantity: "2",
    });
    expect(partial.items[0].amountFen).toBeNull();
    expect(partial.issues.map((item) => item.kind)).toEqual(["missing_amount"]);

    expect(() =>
      setPricingDeclared(project.folder, { declaredTotal: "不是金额" }),
    ).toThrow(/申报总价/);
    expect(() => savePricingItem(project.folder, { name: "  " })).toThrow(
      /名称/,
    );
  } finally {
    project.cleanup();
  }
});

test("分项或合计溢出时保留原有已确认报价", () => {
  const project = setup();
  try {
    savePricingItem(project.folder, {
      name: "主材",
      quantity: "1",
      unitPrice: "90071992547409.91",
    });
    const confirmed = confirmPricing(project.folder);
    for (const unitPrice of ["0.01", "90071992547409.92"]) {
      expect(() =>
        savePricingItem(project.folder, {
          name: "附加",
          quantity: "1",
          unitPrice,
        }),
      ).toThrow(/超出金额范围/);
      expect(readPricing(project.folder)).toEqual(confirmed);
    }
  } finally {
    project.cleanup();
  }
});

test("报价追加整批提交，错误行回滚先前分项", () => {
  const project = setup();
  try {
    const item = { name: "巡检", quantity: "2", unitPrice: "120" };
    expect(() =>
      appendPricingItems(project.folder, [item, { ...item, name: "" }]),
    ).toThrow();
    expect(readPricing(project.folder).items).toEqual([]);
    const result = appendPricingItems(project.folder, [
      item,
      { ...item, name: "运输", unitPrice: "5.50" },
    ]);
    expect(result.summary.totalFen).toBe(25100);
    expect(result.items.map((row) => row.name)).toEqual(["巡检", "运输"]);
  } finally {
    project.cleanup();
  }
});

test("仅施工标套用确认后的报价，修改报价不影响已经读取的清单", () => {
  const project = setup();
  const db = new DatabaseSync(join(project.folder, "project.db"));
  try {
    appendPricingItems(project.folder, [
      { name: "挖土方", quantity: "1", unitPrice: "100" },
      { name: "税金", quantity: "1", unitPrice: "9" },
    ]);
    confirmPricing(project.folder);
    expect(confirmedConstructionItems(db)).toEqual([]);
    db.prepare(
      "INSERT INTO scope_version(version,token,payload_json,confirmed_at) VALUES(1,?,?,?)",
    ).run(
      "test",
      JSON.stringify({
        files: [{ blocks: [{ text: "标准施工招标文件 已标价工程量清单" }] }],
      }),
      new Date().toISOString(),
    );
    db.exec("UPDATE step_state SET status='completed' WHERE step_key='import'");
    const frozen = confirmedConstructionItems(db);
    expect(frozen.map((item) => item.amountFen)).toEqual([10000, 900]);
    const changed = savePricingItem(project.folder, {
      name: "增值税",
      quantity: "1",
      unitPrice: "9",
    });
    expect(changed.issues.map((i) => i.kind)).toContain(
      "construction_boq_mismatch",
    );
    expect(confirmedConstructionItems(db)).toEqual([]);
    expect(frozen).toHaveLength(2);
  } finally {
    db.close();
    project.cleanup();
  }
});
