import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  DeliveryField,
  ServicePeriodConfirmation,
  ServicePeriodFact,
  ServicePeriodReview,
  ServicePeriodState,
} from "@chengtou/contracts";
import { servicePeriodLabels } from "@chengtou/contracts";
import { readAnalysisFromDatabase } from "./analysis-results";
import { readOutlineSelectionFromDatabase } from "./outline-confirmation";

const factKey = "service_period";

function reviewServicePeriod(
  db: DatabaseSync,
  outline = readOutlineSelectionFromDatabase(db),
): ServicePeriodReview {
  if (!outline.confirmation || outline.needsReview)
    return { status: "outline_required" };
  const { id, snapshot } = outline.confirmation;
  // The current outline comparison already validates the exact six analysis versions in this transaction.
  const analysis = readAnalysisFromDatabase<DeliveryField[]>(
    db,
    "deliveryAndServiceRequirements",
  );
  const { result } = analysis;
  if (
    !result ||
    result.error ||
    result.scopeVersion !== snapshot.scopeVersion ||
    analysis.lockedVersion !== snapshot.scopeVersion
  )
    return { status: "outline_required" };

  const candidates: ServicePeriodFact[] = [];
  for (const { label, value, source } of result.payload ?? []) {
    if (!servicePeriodLabels.some((name) => name === label) || !value.trim())
      continue;
    const { fileId, generation, ordinal, row, label: citation } = source;
    candidates.push({
      key: factKey,
      scopeVersion: snapshot.scopeVersion,
      outlineConfirmationId: id,
      analysisResultVersion: result.version,
      value,
      source: { fileId, generation, ordinal, row, label: citation },
    });
  }
  if (candidates.length === 0) return { status: "not_found" };
  const keyOf = (fact: ServicePeriodFact) =>
    createHash("sha256").update(JSON.stringify(fact)).digest("hex");
  if (candidates.length > 1)
    return {
      status: "ambiguous",
      candidates: candidates.map((fact) => ({
        ...fact,
        reviewKey: keyOf(fact),
      })),
    };
  const fact = candidates[0];
  return { status: "ready", reviewKey: keyOf(fact), fact };
}

/** 只接受当次确认目录、解析版本和具体出处共同生成的候选。 */
function selectedFact(
  review: ServicePeriodReview,
  key: unknown,
): ServicePeriodFact | undefined {
  if (review.status === "ready" && review.reviewKey === key) return review.fact;
  if (review.status === "ambiguous") {
    for (const { reviewKey, ...fact } of review.candidates) {
      if (reviewKey === key) return fact;
    }
  }
  return undefined;
}

function latestConfirmation(db: DatabaseSync) {
  const row = db
    .prepare(
      "SELECT id, review_key, snapshot_json, confirmed_at FROM project_fact_confirmation WHERE fact_key=? ORDER BY sequence DESC LIMIT 1",
    )
    .get(factKey);
  if (!row) return null;
  const confirmation: ServicePeriodConfirmation = {
    id: String(row.id),
    confirmedAt: String(row.confirmed_at),
    fact: JSON.parse(String(row.snapshot_json)) as ServicePeriodFact,
  };
  return { reviewKey: row.review_key, confirmation };
}

export function readServicePeriodFromDatabase(
  db: DatabaseSync,
  outline?: ReturnType<typeof readOutlineSelectionFromDatabase>,
): ServicePeriodState {
  const review = reviewServicePeriod(db, outline);
  const latest = latestConfirmation(db);
  return {
    review,
    confirmation: latest?.confirmation ?? null,
    needsReview: latest !== null && !selectedFact(review, latest.reviewKey),
  };
}

export function readServicePeriod(folder: string): ServicePeriodState {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readServicePeriodFromDatabase(db);
  } finally {
    db.close();
  }
}

export function confirmServicePeriod(
  folder: string,
  reviewKey: string,
): ServicePeriodConfirmation {
  if (typeof reviewKey !== "string" || !/^[a-f0-9]{64}$/.test(reviewKey))
    throw new Error("未取得有效的服务期限预览，请重新读取。");
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const review = reviewServicePeriod(db);
    if (review.status === "outline_required")
      throw new Error("请先确认当前一级目录。");
    const fact = selectedFact(review, reviewKey);
    if (!fact)
      throw new Error("服务期限或目录已变化，请重新核对并选择唯一的期限。");

    const latest = latestConfirmation(db);
    if (latest?.reviewKey === reviewKey) {
      db.exec("COMMIT");
      return latest.confirmation;
    }
    const id = randomUUID();
    const confirmedAt = new Date().toISOString();
    db.prepare(
      "INSERT INTO project_fact_confirmation (id, fact_key, outline_confirmation_id, review_key, snapshot_json, confirmed_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(
      id,
      factKey,
      fact.outlineConfirmationId,
      reviewKey,
      JSON.stringify(fact),
      confirmedAt,
    );
    db.prepare("UPDATE project SET updated_at=?").run(confirmedAt);
    db.exec("COMMIT");
    return { id, confirmedAt, fact };
  } finally {
    db.close();
  }
}
