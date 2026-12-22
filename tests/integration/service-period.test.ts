import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import type { ServicePeriodFact } from "@chengtou/contracts";
import { servicePeriodLabels } from "@chengtou/contracts";
import {
  confirmAnalysis,
  runAnalysis,
} from "../../apps/desktop/src/main/modules/analysis/analysis-results";
import {
  confirmScope,
  projectScopes,
} from "../../apps/desktop/src/main/modules/project/bid-scopes";
import { delivery, runDelivery } from "../../apps/desktop/src/main/delivery";
import { outlineCandidates } from "../../apps/desktop/src/main/modules/outline/outline-candidates";
import {
  confirmOutlineSelection,
  readOutlineSelection,
} from "../../apps/desktop/src/main/modules/outline/outline-confirmation";
import { saveOutlineDraft } from "../../apps/desktop/src/main/modules/outline/outline-draft";
import {
  readOutlineScoreMappings,
  saveOutlineScoreMapping,
} from "../../apps/desktop/src/main/modules/outline/outline-score-mapping";
import { runProjectInfo } from "../../apps/desktop/src/main/modules/project/project-info";
import { runProjectOverview } from "../../apps/desktop/src/main/modules/project/project-overview";
import {
  confirmServicePeriod,
  readServicePeriod,
} from "../../apps/desktop/src/main/modules/facts/project-facts";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import {
  PROJECT_SCHEMA_VERSION,
  SERVICE_PERIOD_DECOUPLE_SCHEMA_VERSION,
} from "../../apps/desktop/src/main/project-schema";
import { importSource } from "../../apps/desktop/src/main/modules/ingest/project-sources";
import { runPurchaser } from "../../apps/desktop/src/main/modules/analysis/purchaser";
import { runResponseRequirements } from "../../apps/desktop/src/main/response-requirements";
import { convertSource } from "../../apps/desktop/src/main/modules/ingest/source-conversion";
import {
  runTechnicalScores,
  technicalScores,
} from "../../apps/desktop/src/main/modules/outline/technical-scores";
import {
  confirmRange,
  previewRange,
} from "../../apps/desktop/src/main/modules/project/working-range";
import { draftChapters } from "./support/outline";

async function prepareAnalyzedProject(name: string) {
  const root = mkdtempSync(join(tmpdir(), "bid-period-"));
  const store = new ProjectStore(root);
  const { id } = store.create(name);
  const folder = store.projectFolder(id);
  const { sourceId } = await importSource(
    folder,
    resolve("resources/fixtures/lot-scores.docx"),
  );
  await convertSource(folder, sourceId);
  const scope = projectScopes(folder);
  confirmScope(folder, scope.revision, scope.candidates[1].id);
  const scopeVersion = confirmRange(folder, previewRange(folder).token);
  for (const run of [
    runProjectInfo,
    runProjectOverview,
    runPurchaser,
    runTechnicalScores,
    runResponseRequirements,
    runDelivery,
  ])
    run(folder, scopeVersion);
  confirmAnalysis(folder, {
    scopeVersion,
    versions: {
      projectInfo: 1,
      projectOverview: 1,
      partAInfo: 1,
      techRequirements: 1,
      deliveryAndServiceRequirements: 1,
      responseFileRequirements: 1,
    },
  });
  return { root, store, id, folder, sourceId, scopeVersion };
}

function confirmOutline(folder: string, scopeVersion: number) {
  const { confirmedAt, analysisRevision } = technicalScores(folder);
  const [chapter] = outlineCandidates(folder, scopeVersion, confirmedAt!);
  saveOutlineDraft(folder, {
    scopeVersion,
    analysisConfirmedAt: confirmedAt!,
    analysisRevision: analysisRevision!,
    expectedVersion: 0,
    chapters: draftChapters([chapter]),
  });
  const mappings = readOutlineScoreMappings(folder)!;
  for (const item of mappings.items)
    saveOutlineScoreMapping(folder, {
      basisKey: mappings.basisKey,
      scoreId: item.scoreId,
      decision: { kind: "chapter", chapterId: chapter.id },
    });
  return confirmOutlineSelection(
    folder,
    readOutlineSelection(folder).review!.reviewKey,
  );
}

function outlineCount(folder: string) {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    return Number(
      db.prepare("SELECT count(*) AS n FROM outline_confirmation").get()?.n,
    );
  } finally {
    db.close();
  }
}

function columnRequired(folder: string) {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    return Number(
      db
        .prepare(
          "SELECT \"notnull\" AS required FROM pragma_table_info('project_fact_confirmation') WHERE name='outline_confirmation_id'",
        )
        .get()?.required,
    );
  } finally {
    db.close();
  }
}

test("范围未锁定时不能核对期限，不伪造目录确认", () => {
  const root = mkdtempSync(join(tmpdir(), "bid-period-empty-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("空项目");
    const folder = store.projectFolder(id);
    expect(readServicePeriod(folder)).toEqual({
      review: { status: "scope_required" },
      confirmation: null,
      needsReview: false,
    });
    expect(() => confirmServicePeriod(folder, "a".repeat(64))).toThrow("范围");
    expect(outlineCount(folder)).toBe(0);
    expect(readOutlineSelection(folder).confirmation).toBeNull();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("目录确认前可按当前范围和解析来源确认期限，冲突须人工选择", async () => {
  const { root, folder, scopeVersion } =
    await prepareAnalyzedProject("目录前确认");
  try {
    const unique = readServicePeriod(folder);
    expect(unique.review.status).toBe("ready");
    if (unique.review.status !== "ready") throw new Error("预期有唯一期限");
    const uniqueKey = unique.review.reviewKey;
    expect(unique.review.fact.outlineConfirmationId).toBeUndefined();
    expect(unique.review.fact.scopeVersion).toBe(scopeVersion);
    expect(unique.review.fact.analysisResultVersion).toBe(1);
    const saved = confirmServicePeriod(folder, uniqueKey);
    expect(saved.fact.outlineConfirmationId).toBeUndefined();
    expect(confirmServicePeriod(folder, uniqueKey)).toEqual(saved);
    expect(readOutlineSelection(folder).confirmation).toBeNull();
    expect(outlineCount(folder)).toBe(0);
    expect(readServicePeriod(folder)).toMatchObject({
      confirmation: saved,
      needsReview: false,
    });
    const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
    try {
      expect(
        db
          .prepare(
            "SELECT outline_confirmation_id FROM project_fact_confirmation WHERE id=?",
          )
          .get(saved.id),
      ).toEqual({ outline_confirmation_id: null });
    } finally {
      db.close();
    }

    const sourceFields = delivery(folder).result!.fields;
    const [original] = sourceFields;
    runAnalysis(folder, "deliveryAndServiceRequirements", scopeVersion, () => [
      original,
      { ...original, label: "运维服务期", value: "自验收之日起六个月" },
    ]);
    const conflict = readServicePeriod(folder);
    expect(conflict.review.status).toBe("ambiguous");
    expect(conflict.needsReview).toBe(true);
    expect(conflict.confirmation).toEqual(saved);
    expect(() => confirmServicePeriod(folder, uniqueKey)).toThrow("已变化");
    if (conflict.review.status !== "ambiguous") throw new Error("预期多处期限");
    const chosen = confirmServicePeriod(
      folder,
      conflict.review.candidates[1].reviewKey,
    );
    expect(chosen.fact.value).toBe("自验收之日起六个月");
    expect(chosen.id).not.toBe(saved.id);
    expect(readOutlineSelection(folder).confirmation).toBeNull();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("目录复核或重确认不使期限过期，解析版本变化才待复核", async () => {
  const { root, folder, scopeVersion } =
    await prepareAnalyzedProject("期限过期");
  try {
    const period = readServicePeriod(folder).review;
    if (period.status !== "ready") throw new Error("预期有唯一期限");
    const saved = confirmServicePeriod(folder, period.reviewKey);
    const firstOutline = confirmOutline(folder, scopeVersion);
    expect(readServicePeriod(folder)).toMatchObject({
      confirmation: saved,
      needsReview: false,
      review: { status: "ready" },
    });
    const mappings = readOutlineScoreMappings(folder)!;
    saveOutlineScoreMapping(folder, {
      basisKey: mappings.basisKey,
      scoreId: mappings.items[0].scoreId,
      decision: { kind: "not_applicable", reason: "样本仅验证期限解耦" },
    });
    expect(readOutlineSelection(folder).needsReview).toBe(true);
    expect(readServicePeriod(folder)).toMatchObject({
      confirmation: saved,
      needsReview: false,
    });
    const secondOutline = confirmOutlineSelection(
      folder,
      readOutlineSelection(folder).review!.reviewKey,
    );
    expect(secondOutline.id).not.toBe(firstOutline.id);
    expect(readServicePeriod(folder)).toMatchObject({
      confirmation: saved,
      needsReview: false,
    });
    expect(confirmServicePeriod(folder, period.reviewKey)).toEqual(saved);

    const sourceFields = delivery(folder).result!.fields;
    runAnalysis(folder, "deliveryAndServiceRequirements", scopeVersion, () =>
      sourceFields.map((field) =>
        servicePeriodLabels.some((name) => name === field.label)
          ? { ...field, value: "自验收之日起二十四个月" }
          : field,
      ),
    );
    const stale = readServicePeriod(folder);
    expect(stale.needsReview).toBe(true);
    expect(stale.confirmation).toEqual(saved);
    expect(stale.review.status).toBe("ready");
    if (stale.review.status !== "ready") throw new Error("预期新期限可确认");
    expect(() => confirmServicePeriod(folder, period.reviewKey)).toThrow(
      "已变化",
    );
    const refreshed = confirmServicePeriod(folder, stale.review.reviewKey);
    expect(refreshed.id).not.toBe(saved.id);
    expect(refreshed.fact.value).toBe("自验收之日起二十四个月");
    expect(refreshed.fact.analysisResultVersion).toBeGreaterThan(1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("历史确认保留目录编号仍按范围和解析来源匹配，迁移后可空", async () => {
  const { root, store, id, folder, scopeVersion } =
    await prepareAnalyzedProject("历史期限");
  try {
    const period = readServicePeriod(folder).review;
    if (period.status !== "ready") throw new Error("预期有唯一期限");
    const outline = confirmOutline(folder, scopeVersion);
    const historical: ServicePeriodFact = {
      ...period.fact,
      outlineConfirmationId: outline.id,
    };
    const oldKey = createHash("sha256")
      .update(JSON.stringify(historical))
      .digest("hex");
    const confirmationId = randomUUID();
    const confirmedAt = new Date().toISOString();
    const db = new DatabaseSync(join(folder, "project.db"));
    try {
      db.exec("PRAGMA foreign_keys=ON");
      db.prepare(
        "INSERT INTO project_fact_confirmation (id, fact_key, outline_confirmation_id, review_key, snapshot_json, confirmed_at) VALUES (?, ?, ?, ?, ?, ?)",
      ).run(
        confirmationId,
        "service_period",
        outline.id,
        oldKey,
        JSON.stringify(historical),
        confirmedAt,
      );
    } finally {
      db.close();
    }
    const state = readServicePeriod(folder);
    expect(state.needsReview).toBe(false);
    expect(state.confirmation).toMatchObject({
      id: confirmationId,
      fact: historical,
    });
    expect(confirmServicePeriod(folder, period.reviewKey).id).toBe(
      confirmationId,
    );

    const downgrade = new DatabaseSync(join(folder, "project.db"));
    try {
      downgrade.exec("PRAGMA foreign_keys=OFF");
      downgrade.exec(`CREATE TABLE project_fact_confirmation_legacy (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          fact_key TEXT NOT NULL,
          outline_confirmation_id TEXT NOT NULL REFERENCES outline_confirmation(id),
          review_key TEXT NOT NULL,
          snapshot_json TEXT NOT NULL,
          confirmed_at TEXT NOT NULL
        );
        INSERT INTO project_fact_confirmation_legacy
          (sequence,id,fact_key,outline_confirmation_id,review_key,snapshot_json,confirmed_at)
          SELECT sequence,id,fact_key,outline_confirmation_id,review_key,snapshot_json,confirmed_at
          FROM project_fact_confirmation;
        DROP TABLE project_fact_confirmation;
        ALTER TABLE project_fact_confirmation_legacy RENAME TO project_fact_confirmation;
        CREATE INDEX project_fact_confirmation_latest
          ON project_fact_confirmation (fact_key, sequence DESC);
        PRAGMA user_version=56;`);
      downgrade.exec("PRAGMA foreign_keys=ON");
    } finally {
      downgrade.close();
    }
    expect(columnRequired(folder)).toBe(1);
    store.open(id);
    expect(columnRequired(folder)).toBe(0);
    const upgraded = new DatabaseSync(join(folder, "project.db"), {
      readOnly: true,
    });
    try {
      expect(upgraded.prepare("PRAGMA user_version").get()).toMatchObject({
        user_version: PROJECT_SCHEMA_VERSION,
      });
      expect(SERVICE_PERIOD_DECOUPLE_SCHEMA_VERSION).toBeLessThanOrEqual(
        PROJECT_SCHEMA_VERSION,
      );
      expect(
        upgraded
          .prepare(
            "SELECT outline_confirmation_id FROM project_fact_confirmation WHERE id=?",
          )
          .get(confirmationId),
      ).toEqual({ outline_confirmation_id: outline.id });
    } finally {
      upgraded.close();
    }
    expect(readServicePeriod(folder)).toMatchObject({
      confirmation: { id: confirmationId },
      needsReview: false,
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
