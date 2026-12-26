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
import {
  constructionPeriodLabels,
  serviceOnlyPeriodLabels,
  servicePeriodLabels,
} from "@chengtou/contracts";
import { readAnalysisFromDatabase } from "../analysis/analysis-results";
import { tenderKindFromDatabase } from "../analysis/tender-kind";

const factKey = "service_period";

function citation(
  source: ServicePeriodFact["source"],
): ServicePeriodFact["source"] {
  const { fileId, generation, ordinal, row, label } = source;
  return {
    fileId,
    generation,
    ordinal,
    ...(row === undefined ? {} : { row }),
    label,
  };
}

/** 当前核对身份：范围、解析版本、原文出处和期限文本。不含目录确认。 */
function factIdentity(fact: ServicePeriodFact) {
  return {
    key: fact.key,
    scopeVersion: fact.scopeVersion,
    analysisResultVersion: fact.analysisResultVersion,
    value: fact.value,
    source: citation(fact.source),
  };
}

function keyOf(fact: ServicePeriodFact) {
  return createHash("sha256")
    .update(JSON.stringify(factIdentity(fact)))
    .digest("hex");
}

function sameFact(left: ServicePeriodFact, right: ServicePeriodFact) {
  return keyOf(left) === keyOf(right);
}

function reviewServicePeriod(db: DatabaseSync): ServicePeriodReview {
  const analysis = readAnalysisFromDatabase<DeliveryField[]>(
    db,
    "deliveryAndServiceRequirements",
  );
  const scope = analysis.lockedVersion;
  const { result } = analysis;
  if (
    scope === null ||
    !result ||
    result.error ||
    result.scopeVersion !== scope
  )
    return { status: "scope_required" };

  const kind = tenderKindFromDatabase(db);
  const preferred =
    kind === "construction"
      ? constructionPeriodLabels
      : serviceOnlyPeriodLabels;
  const ranked = (labels: readonly string[]) => {
    const found: ServicePeriodFact[] = [];
    for (const { label, value, source } of result.payload ?? []) {
      if (!labels.some((name) => name === label) || !value.trim()) continue;
      found.push({
        key: factKey,
        scopeVersion: scope,
        analysisResultVersion: result.version,
        value,
        source: citation(source),
      });
    }
    return found;
  };
  let candidates = ranked(preferred);
  if (!candidates.length) candidates = ranked(servicePeriodLabels);
  if (kind === "construction") candidates = collapseDurations(candidates);
  if (candidates.length === 0) return { status: "not_found" };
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

function durationKey(value: string) {
  const match = /(\d+)\s*个?日历天/.exec(value.replace(/\s/g, ""));
  return match ? match[1] + "日历天" : value.trim();
}

/** 施工标多处「总工期 / 768 日历天」视为同一工期，取最短规范形，避免脏串胜出。 */
function collapseDurations(candidates: ServicePeriodFact[]) {
  const groups = new Map<string, ServicePeriodFact[]>();
  for (const fact of candidates) {
    const key = durationKey(fact.value);
    const list = groups.get(key) ?? [];
    list.push(fact);
    groups.set(key, list);
  }
  if (groups.size !== 1) return candidates;
  const [same] = groups.values();
  const picked =
    same.find((fact) => durationKey(fact.value) === fact.value) ??
    same.reduce((best, fact) =>
      fact.value.length <= best.value.length ? fact : best,
    );
  const canonical = durationKey(picked.value);
  return canonical === picked.value
    ? [picked]
    : [{ ...picked, value: canonical }];
}

/** 只接受当前范围和解析来源生成的候选。 */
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

function matchingFact(
  review: ServicePeriodReview,
  latest: { reviewKey: unknown; confirmation: ServicePeriodConfirmation },
) {
  const byKey = selectedFact(review, latest.reviewKey);
  if (byKey) return byKey;
  if (
    review.status === "ready" &&
    sameFact(review.fact, latest.confirmation.fact)
  )
    return review.fact;
  if (review.status === "ambiguous") {
    for (const candidate of review.candidates) {
      if (sameFact(candidate, latest.confirmation.fact)) return candidate;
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
): ServicePeriodState {
  const review = reviewServicePeriod(db);
  const latest = latestConfirmation(db);
  return {
    review,
    confirmation: latest?.confirmation ?? null,
    needsReview: latest !== null && !matchingFact(review, latest),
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
    if (
      review.status === "scope_required" ||
      review.status === "outline_required"
    )
      throw new Error("请先锁定投标范围并完成交货和服务要求解析。");
    const fact = selectedFact(review, reviewKey);
    if (!fact)
      throw new Error(
        "服务期限、投标范围或解析来源已变化，请重新核对并选择唯一的期限。",
      );

    const latest = latestConfirmation(db);
    if (
      latest &&
      (latest.reviewKey === reviewKey ||
        sameFact(latest.confirmation.fact, fact))
    ) {
      db.exec("COMMIT");
      return latest.confirmation;
    }
    const id = randomUUID();
    const confirmedAt = new Date().toISOString();
    db.prepare(
      "INSERT INTO project_fact_confirmation (id, fact_key, outline_confirmation_id, review_key, snapshot_json, confirmed_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(id, factKey, null, reviewKey, JSON.stringify(fact), confirmedAt);
    db.prepare("UPDATE project SET updated_at=?").run(confirmedAt);
    db.exec("COMMIT");
    return { id, confirmedAt, fact };
  } finally {
    db.close();
  }
}
