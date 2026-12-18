import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { WorkMode } from "@chengtou/contracts";
import { expect, test } from "vitest";
import { ProjectStore } from "../../apps/desktop/src/main/projects";

function tempStore() {
  const root = mkdtempSync(join(tmpdir(), "bid-modes-"));
  return { root, store: new ProjectStore(root) };
}

test("新建项目按模式生成步骤集合，模式写进数据库与清单", () => {
  const { root, store } = tempStore();
  try {
    const full = store.create("完整投标", undefined, "full");
    expect(full.mode).toBe("full");
    expect(Object.keys(full.steps).sort()).toEqual([
      "analysis",
      "export",
      "facts",
      "import",
      "outline",
      "template",
      "writing",
    ]);
    const manifest = JSON.parse(
      readFileSync(join(root, full.id, "manifest.json"), "utf8"),
    ) as { mode: string };
    expect(manifest.mode).toBe("full");

    const technical = store.create("独立技术标");
    expect(technical.mode).toBe("technical");
    expect(Object.keys(technical.steps)).not.toContain("template");

    const business = store.create("独立商务标", undefined, "business");
    expect(business.mode).toBe("business");
    expect(Object.keys(business.steps).sort()).toEqual([
      "analysis",
      "export",
      "facts",
      "import",
      "template",
      "writing",
    ]);
    expect(Object.keys(business.steps)).not.toContain("outline");
    expect(Object.keys(business.steps)).toContain("template");

    expect(() =>
      store.create("未知模式", undefined, "hybrid" as WorkMode),
    ).toThrow("工作模式无效");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("切换模式保留已有数据，离开模式的步骤状态仍在库里", () => {
  const { root, store } = tempStore();
  try {
    const { id } = store.create("切换演练");
    const db = new DatabaseSync(join(root, id, "project.db"));
    try {
      db.prepare(
        "UPDATE step_state SET status='completed' WHERE step_key='import'",
      ).run();
    } finally {
      db.close();
    }

    const full = store.switchMode(id, "full");
    expect(full.mode).toBe("full");
    expect(full.steps.import).toBe("completed");
    expect(full.steps.template).toBe("not_started");

    const back = store.switchMode(id, "technical");
    expect(back.mode).toBe("technical");
    expect(back.steps.template).toBeUndefined();
    expect(back.steps.import).toBe("completed");

    const check = new DatabaseSync(join(root, id, "project.db"), {
      readOnly: true,
    });
    try {
      const row = check
        .prepare("SELECT status FROM step_state WHERE step_key='template'")
        .get();
      expect(row?.status).toBe("not_started");
    } finally {
      check.close();
    }

    const again = store.switchMode(id, "full");
    expect(again.steps.template).toBe("not_started");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("切换影响只读：列出新增与隐藏的步骤，不改数据库", () => {
  const { root, store } = tempStore();
  try {
    const { id } = store.create("影响预览");
    const impact = store.previewModeSwitch(id, "full");
    expect(impact.current).toBe("technical");
    expect(impact.target).toBe("full");
    expect(impact.addedSteps).toEqual(["template"]);
    expect(impact.hiddenSteps).toEqual([]);
    expect(impact.disablesExpansion).toBe(false);
    expect(store.open(id)?.mode).toBe("technical");

    const toBusiness = store.previewModeSwitch(id, "business");
    expect(toBusiness.disablesExpansion).toBe(true);
    expect(toBusiness.addedSteps).toEqual(["template"]);
    expect(toBusiness.hiddenSteps).toEqual(["outline"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("切到独立商务标隐藏已有目录状态，投标模板仍可见", () => {
  const { root, store } = tempStore();
  try {
    const { id } = store.create("完整转商务", undefined, "full");
    const db = new DatabaseSync(join(root, id, "project.db"));
    try {
      db.prepare(
        "UPDATE step_state SET status='completed' WHERE step_key='outline'",
      ).run();
    } finally {
      db.close();
    }

    const impact = store.previewModeSwitch(id, "business");
    expect(impact.hiddenSteps).toEqual(["outline"]);
    expect(impact.addedSteps).toEqual([]);

    const business = store.switchMode(id, "business");
    expect(business.mode).toBe("business");
    expect(business.steps.outline).toBeUndefined();
    expect(business.steps.template).toBe("not_started");

    const check = new DatabaseSync(join(root, id, "project.db"), {
      readOnly: true,
    });
    try {
      const row = check
        .prepare("SELECT status FROM step_state WHERE step_key='outline'")
        .get();
      expect(row?.status).toBe("completed");
    } finally {
      check.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("切到同一模式不重写步骤状态", () => {
  const { root, store } = tempStore();
  try {
    const { id } = store.create("重复切换");
    const db = new DatabaseSync(join(root, id, "project.db"));
    try {
      db.prepare(
        "UPDATE step_state SET status='awaiting_confirmation' WHERE step_key='analysis'",
      ).run();
    } finally {
      db.close();
    }
    const same = store.switchMode(id, "technical");
    expect(same.steps.analysis).toBe("awaiting_confirmation");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
