import {
  technicalAnalysisKeys,
  type AnalysisConfirmation,
} from "@chengtou/contracts";
import { confirmAnalysis } from "../../apps/desktop/src/main/analysis-results";
import { withProject } from "../../apps/desktop/src/main/infra/db/project-transaction";
import { configureLibraryPath } from "../../apps/desktop/src/main/modules/library/library-location";
import { saveLibraryProfile } from "../../apps/desktop/src/main/modules/library/company-profile";
import {
  readBusinessFill,
  resolveBusinessAuthorities,
  reviewBusinessField,
  setBusinessFieldValue,
} from "../../apps/desktop/src/main/modules/business/business-fill";
import { confirmTemplate } from "../../apps/desktop/src/main/modules/template/template-field-edit";
import { importTemplateDraft } from "../../apps/desktop/src/main/modules/template/template-import";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { writeTemplateDraft } from "./support/template-draft";

async function setup() {
  const root = mkdtempSync(join(tmpdir(), "bid-dependencies-"));
  const libraryFile = join(root, "library.db");
  configureLibraryPath(libraryFile);
  const saved = saveLibraryProfile(libraryFile, {
    name: "测试建设集团",
    legalRepresentative: "张三",
    address: "福州市鼓楼区",
    contactPerson: null,
  });
  if (saved.status !== "saved") throw new Error("资信库保存失败");

  const store = new ProjectStore(root);
  const { id } = store.create("依赖失效测试", undefined, "full");
  const folder = join(root, id);
  const draft = join(root, "底稿.docx");
  await writeTemplateDraft(draft, ["项目编号", "投标人名称", "致函单位"]);
  await importTemplateDraft(folder, draft);

  const db = new DatabaseSync(join(folder, "project.db"));
  const now = new Date().toISOString();
  db.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
  db.prepare(
    "INSERT INTO scope_version(version,token,payload_json,confirmed_at) VALUES(1,?,?,?)",
  ).run("test-token", "{}", now);
  db.exec("UPDATE step_state SET status='completed' WHERE step_key='import'");
  const versions = {} as AnalysisConfirmation["versions"];
  for (const key of technicalAnalysisKeys) {
    versions[key] = 1;
    const payload =
      key === "projectInfo"
        ? [{ label: "项目编号", value: "CT-2026-001" }]
        : { manual: { state: "not_applicable", reason: "测试无需此项" } };
    db.prepare(
      "INSERT INTO analysis_result(item_key,version,scope_version,payload_json,error,created_at) VALUES(?,1,1,?,NULL,?)",
    ).run(key, JSON.stringify(payload), now);
  }
  db.exec("COMMIT");
  db.close();
  confirmAnalysis(folder, { scopeVersion: 1, versions });
  confirmTemplate(folder);
  return {
    folder,
    cleanup: () => {
      configureLibraryPath(null);
      rmSync(root, { recursive: true, force: true });
    },
  };
}

function fieldId(folder: string, name: string): string {
  const field = readBusinessFill(folder).values.find(
    (item) => item.name === name,
  );
  if (!field) throw new Error(`找不到字段 ${name}`);
  return field.fieldId;
}

function dependencies(folder: string) {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    return db
      .prepare(
        "SELECT owner_id,dep_type,dep_id,dep_version FROM dependency ORDER BY owner_id",
      )
      .all() as Record<string, unknown>[];
  } finally {
    db.close();
  }
}

function bumpAnalysis(folder: string, version: number) {
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.prepare(
      "INSERT INTO analysis_result(item_key,version,scope_version,payload_json,error,created_at) VALUES('projectInfo',?,1,?,NULL,?)",
    ).run(
      version,
      JSON.stringify([{ label: "项目编号", value: `CT-${version}` }]),
      new Date().toISOString(),
    );
  } finally {
    db.close();
  }
}

test("V52 放开依赖表取值范围并建规则表", async () => {
  const project = await setup();
  try {
    const db = new DatabaseSync(join(project.folder, "project.db"));
    try {
      expect(db.prepare("PRAGMA user_version").get()).toMatchObject({
        user_version: 52,
      });
      expect(
        db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='rule_table'",
          )
          .get(),
      ).toBeTruthy();
      // 旧 CHECK 会拒绝新的 owner_type；V52 重建后应能写入。
      expect(() =>
        db
          .prepare(
            "INSERT INTO dependency(owner_type,owner_id,dep_type,dep_id,dep_version) VALUES('rule_table','r1','outline','n1',1)",
          )
          .run(),
      ).not.toThrow();
    } finally {
      db.close();
    }
  } finally {
    project.cleanup();
  }
});

test("解析项变化只标引用它的字段，不整体清空其它值", async () => {
  const project = await setup();
  try {
    withProject(project.folder, (db) =>
      resolveBusinessAuthorities(project.folder, db),
    );
    const id = fieldId(project.folder, "项目编号");
    const before = readBusinessFill(project.folder);
    expect(before.reviewFieldIds).toEqual([]);
    expect(before.values.find((item) => item.name === "项目编号")?.value).toBe(
      "CT-2026-001",
    );
    expect(
      before.values.find((item) => item.name === "投标人名称")?.value,
    ).toBe("测试建设集团");
    expect(dependencies(project.folder)).toMatchObject([
      {
        owner_id: id,
        dep_type: "analysis",
        dep_id: "projectInfo",
        dep_version: 1,
      },
    ]);

    bumpAnalysis(project.folder, 2);
    const stale = readBusinessFill(project.folder);
    expect(stale.reviewFieldIds).toEqual([id]);
    expect(stale.values.find((item) => item.fieldId === id)?.needsReview).toBe(
      true,
    );
    // 值仍在，其它字段不受影响。
    expect(stale.values.find((item) => item.fieldId === id)?.value).toBe(
      "CT-2026-001",
    );
    expect(stale.values.find((item) => item.name === "投标人名称")?.value).toBe(
      "测试建设集团",
    );

    const reviewed = reviewBusinessField(project.folder, id);
    expect(reviewed.reviewFieldIds).toEqual([]);
    expect(reviewed.values.find((item) => item.fieldId === id)?.value).toBe(
      "CT-2026-001",
    );
    expect(dependencies(project.folder)[0].dep_version).toBe(2);

    // 人工改值即接管，不再随上游版本待复核。
    setBusinessFieldValue(project.folder, id, "人工编号");
    bumpAnalysis(project.folder, 3);
    const manual = readBusinessFill(project.folder);
    expect(manual.reviewFieldIds).toEqual([]);
    expect(manual.values.find((item) => item.fieldId === id)?.value).toBe(
      "人工编号",
    );
    expect(dependencies(project.folder)).toEqual([]);
  } finally {
    project.cleanup();
  }
});

test("事实变化只标引用该事实的字段，复核后按当前版本重记", async () => {
  const project = await setup();
  try {
    const db = new DatabaseSync(join(project.folder, "project.db"));
    const now = new Date().toISOString();
    db.prepare(
      "INSERT INTO fact_group(id,title,sort_order,version,updated_at) VALUES('g1','项目事实',1,1,?)",
    ).run(now);
    db.prepare(
      `INSERT INTO fact_item(id,group_id,label,value_text,value_strategy,source_kind,
        source_ref_json,status,sort_order,version,updated_at)
       VALUES('f1','g1','致函单位','测试采购人','inherit','user','{}','confirmed',1,1,?)`,
    ).run(now);
    db.close();

    withProject(project.folder, (database) =>
      resolveBusinessAuthorities(project.folder, database),
    );
    const id = fieldId(project.folder, "致函单位");
    expect(
      readBusinessFill(project.folder).values.find((v) => v.fieldId === id)
        ?.value,
    ).toBe("测试采购人");
    expect(dependencies(project.folder)).toContainEqual(
      expect.objectContaining({
        owner_id: id,
        dep_type: "fact",
        dep_id: "f1",
        dep_version: 1,
      }),
    );

    const bump = new DatabaseSync(join(project.folder, "project.db"));
    bump.prepare("UPDATE fact_item SET version=2 WHERE id='f1'").run();
    bump.close();
    const stale = readBusinessFill(project.folder);
    expect(stale.reviewFieldIds).toEqual([id]);
    expect(
      stale.values.find((v) => v.name === "项目编号")?.needsReview,
    ).toBeUndefined();

    reviewBusinessField(project.folder, id);
    expect(dependencies(project.folder)).toContainEqual(
      expect.objectContaining({
        owner_id: id,
        dep_type: "fact",
        dep_id: "f1",
        dep_version: 2,
      }),
    );
    expect(readBusinessFill(project.folder).reviewFieldIds).toEqual([]);
  } finally {
    project.cleanup();
  }
});
