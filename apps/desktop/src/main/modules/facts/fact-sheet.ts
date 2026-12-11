import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  ConfirmFactSheetRequest,
  ConfirmFactSheetResult,
  FactGroup,
  FactItem,
  FactMissingStrategy,
  FactSheet,
  FactSourceRef,
  SaveFactSheetRequest,
  SaveFactSheetResult,
} from "@chengtou/contracts";
import {
  normalizeFactSheetRequest,
  type NormalizedFactSheetRequest,
} from "./fact-sheet-request";

const DEFAULT_STRATEGY: FactMissingStrategy = "placeholder";

function readGroups(db: DatabaseSync): FactGroup[] {
  return db
    .prepare(
      "SELECT id,title,sort_order,version,updated_at FROM fact_group ORDER BY sort_order,id",
    )
    .all()
    .map((row) => ({
      id: String(row.id),
      title: String(row.title),
      sortOrder: Number(row.sort_order),
      version: Number(row.version),
      updatedAt: String(row.updated_at),
    }));
}

function readItems(db: DatabaseSync): FactItem[] {
  return db
    .prepare(
      `SELECT id,group_id,label,value_text,value_strategy,source_kind,source_ref_json,status,sort_order,version,updated_at
        FROM fact_item ORDER BY sort_order,id`,
    )
    .all()
    .map((row) => ({
      id: String(row.id),
      groupId: String(row.group_id),
      label: String(row.label),
      value: row.value_text === null ? null : String(row.value_text),
      valueStrategy: String(row.value_strategy) as FactItem["valueStrategy"],
      sourceKind: String(row.source_kind) as FactItem["sourceKind"],
      sourceRef: JSON.parse(String(row.source_ref_json)) as FactSourceRef,
      status: String(row.status) as FactItem["status"],
      sortOrder: Number(row.sort_order),
      version: Number(row.version),
      updatedAt: String(row.updated_at),
    }));
}

export function readFactSheetFromDatabase(db: DatabaseSync): FactSheet {
  const row = db
    .prepare(
      "SELECT default_strategy,version,confirmed_version,confirmed_at FROM fact_sheet WHERE id=1",
    )
    .get();
  const version = row ? Number(row.version) : 0;
  const confirmedVersion =
    row && row.confirmed_version !== null
      ? Number(row.confirmed_version)
      : null;
  return {
    version,
    defaultStrategy: row
      ? (String(row.default_strategy) as FactMissingStrategy)
      : DEFAULT_STRATEGY,
    groups: readGroups(db),
    items: readItems(db),
    confirmedVersion,
    confirmedAt:
      row && row.confirmed_at !== null ? String(row.confirmed_at) : null,
    needsReview: confirmedVersion !== null && confirmedVersion !== version,
  };
}

export function readFactSheet(folder: string): FactSheet {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readFactSheetFromDatabase(db);
  } finally {
    db.close();
  }
}

type NormalizedItem = NormalizedFactSheetRequest["items"][number];

function sameItemContent(previous: FactItem, next: NormalizedItem) {
  return (
    previous.groupId === next.groupId &&
    previous.label === next.label &&
    previous.value === next.value &&
    previous.valueStrategy === next.valueStrategy &&
    previous.sourceKind === next.sourceKind &&
    JSON.stringify(previous.sourceRef) === JSON.stringify(next.sourceRef)
  );
}

export function saveFactSheet(
  folder: string,
  request: SaveFactSheetRequest,
): SaveFactSheetResult {
  const normalized = normalizeFactSheetRequest(request);
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const current = readFactSheetFromDatabase(db);
    if (current.version !== normalized.expectedVersion) {
      db.exec("COMMIT");
      return { status: "conflict", sheet: current };
    }

    const previousGroups = new Map(
      current.groups.map((group) => [group.id, group] as const),
    );
    const previousItems = new Map(
      current.items.map((item) => [item.id, item] as const),
    );
    const groupIds = new Set(normalized.groups.map(({ id }) => id));
    const itemIds = new Set(normalized.items.map(({ id }) => id));
    const removedGroups = current.groups.filter(({ id }) => !groupIds.has(id));
    const removedItems = current.items.filter(({ id }) => !itemIds.has(id));
    const changedGroups = normalized.groups.filter(
      (group) => previousGroups.get(group.id)?.title !== group.title,
    );
    const changedItems = normalized.items.filter((item) => {
      const previous = previousItems.get(item.id);
      return !previous || !sameItemContent(previous, item);
    });
    const strategyChanged =
      normalized.defaultStrategy !== null &&
      normalized.defaultStrategy !== current.defaultStrategy;
    const contentChanged =
      removedGroups.length > 0 ||
      removedItems.length > 0 ||
      changedGroups.length > 0 ||
      changedItems.length > 0 ||
      strategyChanged;
    const orderChanged =
      normalized.groups.some(
        (group) => previousGroups.get(group.id)?.sortOrder !== group.sortOrder,
      ) ||
      normalized.items.some(
        (item) => previousItems.get(item.id)?.sortOrder !== item.sortOrder,
      );
    if (!contentChanged && !orderChanged) {
      db.exec("COMMIT");
      return { status: "saved", sheet: current };
    }

    const now = new Date().toISOString();
    const removeGroup = db.prepare("DELETE FROM fact_group WHERE id=?");
    const removeItem = db.prepare("DELETE FROM fact_item WHERE id=?");
    for (const { id } of removedItems) removeItem.run(id);
    for (const { id } of removedGroups) removeGroup.run(id);

    const writeGroup = db.prepare(
      `INSERT INTO fact_group (id,title,sort_order,version,updated_at) VALUES (?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET title=excluded.title, sort_order=excluded.sort_order,
          version=excluded.version, updated_at=excluded.updated_at`,
    );
    const reorderGroup = db.prepare(
      "UPDATE fact_group SET sort_order=? WHERE id=?",
    );
    for (const group of normalized.groups) {
      const previous = previousGroups.get(group.id);
      // 只调顺序不算修改事实：内容未变的行沿用原版本和确认状态。
      if (previous && previous.title === group.title)
        reorderGroup.run(group.sortOrder, group.id);
      else
        writeGroup.run(
          group.id,
          group.title,
          group.sortOrder,
          (previous?.version ?? 0) + 1,
          now,
        );
    }

    const writeItem = db.prepare(
      `INSERT INTO fact_item (id,group_id,label,value_text,value_strategy,source_kind,source_ref_json,status,sort_order,version,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET group_id=excluded.group_id, label=excluded.label,
          value_text=excluded.value_text, value_strategy=excluded.value_strategy,
          source_kind=excluded.source_kind, source_ref_json=excluded.source_ref_json,
          status=excluded.status, sort_order=excluded.sort_order,
          version=excluded.version, updated_at=excluded.updated_at`,
    );
    const reorderItem = db.prepare(
      "UPDATE fact_item SET sort_order=? WHERE id=?",
    );
    for (const item of normalized.items) {
      const previous = previousItems.get(item.id);
      if (previous && sameItemContent(previous, item))
        reorderItem.run(item.sortOrder, item.id);
      else
        writeItem.run(
          item.id,
          item.groupId,
          item.label,
          item.value,
          item.valueStrategy,
          item.sourceKind,
          JSON.stringify(item.sourceRef),
          "draft",
          item.sortOrder,
          (previous?.version ?? 0) + 1,
          now,
        );
    }

    const version = contentChanged ? current.version + 1 : current.version;
    db.prepare(
      `INSERT INTO fact_sheet (id,default_strategy,version,confirmed_version,confirmed_at,updated_at)
        VALUES (1,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET default_strategy=excluded.default_strategy,
          version=excluded.version, updated_at=excluded.updated_at`,
    ).run(
      normalized.defaultStrategy ?? current.defaultStrategy,
      version,
      current.confirmedVersion,
      current.confirmedAt,
      now,
    );
    db.prepare("UPDATE project SET updated_at=?").run(now);
    db.exec("COMMIT");
    return { status: "saved", sheet: readFactSheetFromDatabase(db) };
  } finally {
    db.close();
  }
}

export function confirmFactSheet(
  folder: string,
  request: ConfirmFactSheetRequest,
): ConfirmFactSheetResult {
  const expectedVersion = request?.expectedVersion;
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0)
    throw new Error("事实表确认请求无效。");
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const current = readFactSheetFromDatabase(db);
    if (current.version !== expectedVersion) {
      db.exec("COMMIT");
      return { status: "conflict", sheet: current };
    }
    if (current.items.length === 0)
      throw new Error("事实表为空，请先填写事实。");

    const now = new Date().toISOString();
    db.prepare("UPDATE fact_item SET status='confirmed'").run();
    db.prepare(
      "UPDATE fact_sheet SET confirmed_version=version, confirmed_at=?, updated_at=? WHERE id=1",
    ).run(now, now);
    db.prepare("UPDATE project SET updated_at=?").run(now);
    db.exec("COMMIT");
    return { status: "confirmed", sheet: readFactSheetFromDatabase(db) };
  } finally {
    db.close();
  }
}
