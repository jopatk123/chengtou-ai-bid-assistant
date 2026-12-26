import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import {
  detectTenderKind,
  finalExportBlockers,
  periodGateMessage,
  periodNoun,
  periodStatement,
  type DraftExportReview,
} from "@chengtou/contracts";
import { tenderKindFromDatabase } from "../../apps/desktop/src/main/modules/analysis/tender-kind";
import { ProjectStore } from "../../apps/desktop/src/main/projects";

function withProject(
  mode: "full" | "business",
  run: (db: DatabaseSync, store: ProjectStore) => void,
) {
  const root = mkdtempSync(join(tmpdir(), "bid-tender-kind-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("空范围", undefined, mode);
    const db = new DatabaseSync(join(store.projectFolder(id), "project.db"));
    try {
      run(db, store);
    } finally {
      db.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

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

test("施工与服务得分相同时走施工标", () => {
  expect(detectTenderKind(["采购包1：某服务\n标准施工招标文件"])).toBe(
    "construction",
  );
});

test("施工信号在长文本后部仍能识别", () => {
  expect(detectTenderKind(["x".repeat(250_000) + "标准施工招标文件"])).toBe(
    "construction",
  );
});

test("工期门闩文案按标种切换", () => {
  expect(periodNoun("construction")).toBe("工期");
  expect(periodStatement("construction", "768日历天")).toBe(
    "本项目工期：768日历天",
  );
  expect(periodStatement("service", "十二个月")).toBe(
    "本项目服务期限：十二个月",
  );
  expect(periodGateMessage("construction")).toBe("请先确认当前工期。");
  expect(
    finalExportBlockers({ status: "fact_required" }, "construction"),
  ).toEqual(["请先确认当前工期。"]);
  expect(finalExportBlockers({ status: "fact_required" })).toEqual([
    "请先确认当前服务期限。",
  ]);
});

test("施工标定稿不拦近年完成等资格审查空章", () => {
  const review = {
    status: "ready" as const,
    reviewKey: "k",
    snapshot: {
      format: "technical-draft-v1" as const,
      projectName: "五里高新园",
      scopeVersion: 1,
      outlineConfirmationId: "o",
      factConfirmationId: "f",
      chapters: [
        {
          id: "c1",
          title: "施工重点难点",
          status: "ready" as const,
          adoptedId: "a",
          paragraphs: ["正文"],
        },
        {
          id: "c2",
          title: "近年完成的房屋建筑工程",
          status: "missing" as const,
        },
      ],
    },
    warnings: [],
  } as DraftExportReview;
  expect(finalExportBlockers(review, "construction")).toEqual([]);
  expect(finalExportBlockers(review)).toEqual([
    "「近年完成的房屋建筑工程」待填写",
  ]);
});

test("锁定范围缺少 files 时不崩溃，沿用服务标", () => {
  withProject("business", (db, store) => {
    const now = new Date().toISOString();
    db.prepare(
      "INSERT INTO scope_version(version,token,payload_json,confirmed_at) VALUES(1,?,?,?)",
    ).run("token", "{}", now);
    db.exec("UPDATE step_state SET status='completed' WHERE step_key='import'");
    expect(tenderKindFromDatabase(db)).toBe("service");
    expect(store.list()[0]?.steps.writing).toBe("not_started");
  });
});

test("锁定范围有文件但没有块时不崩溃", () => {
  withProject("full", (db) => {
    const now = new Date().toISOString();
    db.prepare(
      "INSERT INTO scope_version(version,token,payload_json,confirmed_at) VALUES(1,?,?,?)",
    ).run(
      "token",
      JSON.stringify({
        files: [{ id: "f", name: "招标.pdf", generation: 1 }],
      }),
      now,
    );
    db.exec("UPDATE step_state SET status='completed' WHERE step_key='import'");
    expect(tenderKindFromDatabase(db)).toBe("service");
  });
});

test("锁定范围缺 files 时回退到招标原件判断施工标", () => {
  withProject("full", (db) => {
    const now = new Date().toISOString();
    db.prepare(
      "INSERT INTO scope_version(version,token,payload_json,confirmed_at) VALUES(1,?,?,?)",
    ).run("token", "{}", now);
    db.exec("UPDATE step_state SET status='completed' WHERE step_key='import'");
    db.prepare(
      `INSERT INTO source_file (id, original_name, stored_path, size_bytes, sha256, imported_at, generation, role)
       VALUES (?,?,?,?,?,?,?,?)`,
    ).run(
      "src-pdf",
      "五里高新园商办综合体项目.pdf",
      "sources/originals/src-pdf.pdf",
      100,
      "sha-kind-fallback",
      now,
      1,
      "tender",
    );
    db.prepare(
      `INSERT INTO source_block (source_file_id, generation, ordinal, content_json)
       VALUES (?,?,?,?)`,
    ).run(
      "src-pdf",
      1,
      0,
      JSON.stringify({
        ordinal: 0,
        kind: "paragraph",
        text: "福建省房屋建筑和市政基础设施工程标准施工招标文件（2022年版）。已标价工程量清单。",
      }),
    );
    expect(tenderKindFromDatabase(db)).toBe("construction");
  });
});
