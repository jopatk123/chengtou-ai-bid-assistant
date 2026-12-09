import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import {
  projectInfoLabels,
  type InfoLabel,
  type InfoField,
  type ProjectInfoState,
  type WorkingCopy,
  type SourceBlock,
} from "@chengtou/contracts";

type FieldResponse = {
  label: InfoLabel;
  value: string;
  fileId: string;
  generation: number;
  ordinal: number;
};

export function blockFields(
  block: SourceBlock,
): { label: InfoLabel; value: string }[] {
  const lines: string[] = [];
  if (block.kind === "table") {
    const [header = [], ...body] = block.rows ?? [];
    const labels = header.map((cell) =>
      projectInfoLabels.find((label) => label === cell.trim()),
    );
    if (labels.length > 0 && labels.every((label) => label !== undefined)) {
      for (const row of body)
        for (const [column, label] of labels.entries()) {
          if (row[column]?.trim()) lines.push(label + "：" + row[column]);
        }
    } else {
      for (const row of block.rows ?? [])
        for (let i = 0; i + 1 < row.length; i += 2) {
          lines.push(row[i].trim().replace(/[:：]$/u, "") + "：" + row[i + 1]);
        }
    }
  } else {
    for (const line of block.text.split(/\r?\n/u)) lines.push(line);
  }
  const fields: { label: InfoLabel; value: string }[] = [];
  for (const line of lines) {
    const match = /^\s*([^:：]+?)\s*[:：]\s*(.+?)\s*$/u.exec(line);
    const label = projectInfoLabels.find((name) => name === match?.[1]);
    if (match && label) fields.push({ label, value: match[2] });
  }
  return fields;
}

function explicitFields(copy: WorkingCopy): FieldResponse[] {
  return copy.files.flatMap((file) =>
    file.blocks.flatMap((block) =>
      blockFields(block).map((field) => ({
        ...field,
        fileId: file.id,
        generation: file.generation,
        ordinal: block.ordinal,
      })),
    ),
  );
}

function validateFields(copy: WorkingCopy, response: unknown): InfoField[] {
  if (!Array.isArray(response)) throw new Error("解析响应格式无效");
  if (!response.length)
    throw new Error(
      "未提取到明确标注的项目名称、项目编号、采购方式或预算金额，请核对原文。",
    );
  return response.map((item) => {
    const file = copy.files.find(
      (source) =>
        source.id === item?.fileId && source.generation === item?.generation,
    );
    const block = file?.blocks.find((block) => block.ordinal === item.ordinal);
    if (
      !file ||
      !block ||
      !projectInfoLabels.includes(item.label) ||
      typeof item.value !== "string" ||
      !item.value.trim() ||
      !blockFields(block).some(
        (field) => field.label === item.label && field.value === item.value,
      )
    )
      throw new Error("解析结果与锁定范围内的原文不符，请核对出处后重试。");
    return {
      label: item.label,
      value: item.value,
      source: {
        fileId: file.id,
        generation: file.generation,
        ordinal: block.ordinal,
        label: `${file.name} · 第 ${file.generation} 代 · 块 ${block.ordinal}`,
        block,
      },
    };
  });
}

function lockedVersion(db: DatabaseSync): number | null {
  const row = db
    .prepare(
      "SELECT max(version) AS version FROM scope_version WHERE (SELECT status FROM step_state WHERE step_key='import')='completed'",
    )
    .get();
  return typeof row?.version === "number" ? row.version : null;
}

export function projectInfo(folder: string): ProjectInfoState {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    const row = db
      .prepare(
        "SELECT * FROM project_info_result ORDER BY version DESC LIMIT 1",
      )
      .get();
    return {
      lockedVersion: lockedVersion(db),
      result: row
        ? {
            version: Number(row.version),
            scopeVersion: Number(row.scope_version),
            fields: JSON.parse(String(row.fields_json)),
            error: row.error ? String(row.error) : undefined,
          }
        : null,
    };
  } finally {
    db.close();
  }
}

export function runProjectInfo(
  folder: string,
  expectedVersion: number,
  extract: (copy: WorkingCopy) => unknown = explicitFields,
) {
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    if (
      !Number.isSafeInteger(expectedVersion) ||
      lockedVersion(db) !== expectedVersion
    )
      throw new Error("投标范围已变化，请核对当前锁定版本");
    const scope = db
      .prepare("SELECT payload_json FROM scope_version WHERE version=?")
      .get(expectedVersion)!;
    const copy = JSON.parse(String(scope.payload_json)) as WorkingCopy;
    let fields: InfoField[] = [];
    let error: string | null = null;
    try {
      fields = validateFields(copy, extract(copy));
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "解析失败";
    }
    const json = JSON.stringify(fields);
    const last = db
      .prepare(
        "SELECT fields_json,error,scope_version FROM project_info_result ORDER BY version DESC LIMIT 1",
      )
      .get();
    if (
      last?.scope_version !== expectedVersion ||
      last.fields_json !== json ||
      last.error !== error
    ) {
      const now = new Date().toISOString();
      db.prepare(
        "INSERT INTO project_info_result(scope_version,fields_json,error,created_at) VALUES (?,?,?,?)",
      ).run(expectedVersion, json, error, now);
      db.prepare("UPDATE project SET updated_at=?").run(now);
    }
    db.exec(
      "UPDATE step_state SET status='in_progress' WHERE step_key='analysis'; COMMIT",
    );
  } finally {
    db.close();
  }
}
