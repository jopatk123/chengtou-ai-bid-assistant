import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { readCredentialRecords } from "../../apps/desktop/src/main/modules/business/credential-records";

function memory(): DatabaseSync {
  return new DatabaseSync(":memory:");
}

function snapshot(db: DatabaseSync) {
  return {
    schema: db
      .prepare("SELECT name, type, sql FROM sqlite_master ORDER BY type, name")
      .all(),
    certificates: tableDump(db, "credential_certificate"),
    performances: tableDump(db, "credential_performance"),
  };
}

function tableDump(db: DatabaseSync, table: string) {
  const exists = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
    .get(table);
  return exists ? db.prepare(`SELECT * FROM ${table} ORDER BY id`).all() : [];
}

test("缺表时证书与业绩都按空列表，且不改库", () => {
  const db = memory();
  try {
    const before = snapshot(db);
    expect(readCredentialRecords(db)).toEqual({
      certificates: [],
      performances: [],
    });
    expect(snapshot(db)).toEqual(before);
  } finally {
    db.close();
  }
});

test("完整行按资信库映射读出，可空列与图片数组保持原值", () => {
  const db = memory();
  try {
    db.exec(`
      CREATE TABLE credential_certificate (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        certificate_no TEXT,
        issuer TEXT,
        valid_from TEXT,
        valid_to TEXT,
        category TEXT,
        image_asset_ids_json TEXT NOT NULL DEFAULT '[]',
        notes TEXT,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE credential_performance (
        id TEXT PRIMARY KEY,
        project_name TEXT NOT NULL,
        client_name TEXT,
        amount REAL,
        completed_at TEXT,
        role TEXT,
        description TEXT,
        proof_asset_ids_json TEXT NOT NULL DEFAULT '[]',
        updated_at TEXT NOT NULL
      );
    `);
    db.prepare(
      `INSERT INTO credential_certificate (
         id, name, certificate_no, issuer, valid_from, valid_to, category,
         image_asset_ids_json, notes, updated_at
       ) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      "ce-1",
      "城市及道路照明工程专业承包一级",
      "D235001",
      "福建省住房和城乡建设厅",
      "2023-07-01",
      "2028-06-30",
      "施工资质",
      JSON.stringify(["asset-1", "asset-2"]),
      "年审通过",
      "2026-01-01T00:00:00.000Z",
    );
    db.prepare(
      `INSERT INTO credential_certificate (
         id, name, certificate_no, issuer, valid_from, valid_to, category,
         image_asset_ids_json, notes, updated_at
       ) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      "ce-2",
      "安全生产许可证",
      null,
      null,
      null,
      null,
      null,
      "不是数组",
      null,
      "2026-02-01T00:00:00.000Z",
    );
    db.prepare(
      `INSERT INTO credential_performance (
         id, project_name, client_name, amount, completed_at, role,
         description, proof_asset_ids_json, updated_at
       ) VALUES (?,?,?,?,?,?,?,?,?)`,
    ).run(
      "pf-1",
      "仓山区城市道路照明设施运维服务",
      "福州市仓山区城市管理局",
      986,
      "2025-03",
      "总承包",
      "含应急抢修",
      JSON.stringify(["proof-1"]),
      "2026-01-01T00:00:00.000Z",
    );
    db.prepare(
      `INSERT INTO credential_performance (
         id, project_name, client_name, amount, completed_at, role,
         description, proof_asset_ids_json, updated_at
       ) VALUES (?,?,?,?,?,?,?,?,?)`,
    ).run(
      "pf-2",
      "在建项目",
      null,
      null,
      null,
      null,
      null,
      "[]",
      "2026-02-01T00:00:00.000Z",
    );

    const before = snapshot(db);
    const records = readCredentialRecords(db);
    expect(records.certificates).toEqual([
      {
        id: "ce-1",
        name: "城市及道路照明工程专业承包一级",
        number: "D235001",
        issuer: "福建省住房和城乡建设厅",
        validFrom: "2023-07-01",
        validUntil: "2028-06-30",
        category: "施工资质",
        imageAssetIds: ["asset-1", "asset-2"],
        notes: "年审通过",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "ce-2",
        name: "安全生产许可证",
        number: null,
        issuer: null,
        validFrom: null,
        validUntil: null,
        category: null,
        imageAssetIds: [],
        notes: null,
        updatedAt: "2026-02-01T00:00:00.000Z",
      },
    ]);
    expect(records.performances).toEqual([
      {
        id: "pf-1",
        projectName: "仓山区城市道路照明设施运维服务",
        clientName: "福州市仓山区城市管理局",
        amountWan: 986,
        completedAt: "2025-03",
        role: "总承包",
        proofAssetIds: ["proof-1"],
        description: "含应急抢修",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "pf-2",
        projectName: "在建项目",
        clientName: null,
        amountWan: null,
        completedAt: null,
        role: null,
        proofAssetIds: [],
        description: null,
        updatedAt: "2026-02-01T00:00:00.000Z",
      },
    ]);
    expect(snapshot(db)).toEqual(before);
  } finally {
    db.close();
  }
});

test("超过 20 条仍全量返回，不做截断", () => {
  const db = memory();
  try {
    db.exec(`
      CREATE TABLE credential_certificate (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE credential_performance (
        id TEXT PRIMARY KEY,
        project_name TEXT NOT NULL,
        completed_at TEXT,
        updated_at TEXT NOT NULL
      );
    `);
    const insertCertificate = db.prepare(
      "INSERT INTO credential_certificate (id, name, updated_at) VALUES (?,?,?)",
    );
    const insertPerformance = db.prepare(
      "INSERT INTO credential_performance (id, project_name, completed_at, updated_at) VALUES (?,?,?,?)",
    );
    for (let i = 1; i <= 21; i++) {
      const n = String(i).padStart(2, "0");
      insertCertificate.run(`ce-${n}`, `证书${n}`, "2026-01-01T00:00:00.000Z");
      insertPerformance.run(
        `pf-${n}`,
        `项目${n}`,
        "2025-01",
        "2026-01-01T00:00:00.000Z",
      );
    }
    const { certificates, performances } = readCredentialRecords(db);
    expect(certificates).toHaveLength(21);
    expect(performances).toHaveLength(21);
    expect(certificates.map((row) => row.id).sort()).toEqual(
      Array.from(
        { length: 21 },
        (_, i) => `ce-${String(i + 1).padStart(2, "0")}`,
      ),
    );
    expect(performances.map((row) => row.id).sort()).toEqual(
      Array.from(
        { length: 21 },
        (_, i) => `pf-${String(i + 1).padStart(2, "0")}`,
      ),
    );
  } finally {
    db.close();
  }
});

test("旧表缺列、signed_at 与缺表均可读，缺列按空值", () => {
  const db = memory();
  try {
    db.exec(`
      CREATE TABLE credential_certificate (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL
      );
      CREATE TABLE credential_performance (
        id TEXT PRIMARY KEY,
        project_name TEXT NOT NULL,
        signed_at TEXT,
        amount REAL
      );
    `);
    db.prepare(
      "INSERT INTO credential_certificate (id, name) VALUES (?,?)",
    ).run("ce-old", "旧版证书");
    db.prepare(
      "INSERT INTO credential_performance (id, project_name, signed_at, amount) VALUES (?,?,?,?)",
    ).run("pf-old", "旧版业绩", "2024-05", 120.5);

    expect(readCredentialRecords(db)).toEqual({
      certificates: [
        {
          id: "ce-old",
          name: "旧版证书",
          number: null,
          issuer: null,
          validFrom: null,
          validUntil: null,
          category: null,
          imageAssetIds: [],
          notes: null,
          updatedAt: "",
        },
      ],
      performances: [
        {
          id: "pf-old",
          projectName: "旧版业绩",
          clientName: null,
          amountWan: 120.5,
          completedAt: "2024-05",
          role: null,
          proofAssetIds: [],
          description: null,
          updatedAt: "",
        },
      ],
    });
  } finally {
    db.close();
  }
});

test("只有一类表时另一类按空列表", () => {
  const db = memory();
  try {
    db.exec(`
      CREATE TABLE credential_certificate (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    db.prepare(
      "INSERT INTO credential_certificate (id, name, updated_at) VALUES (?,?,?)",
    ).run("ce-1", "仅证书", "2026-01-01T00:00:00.000Z");
    const records = readCredentialRecords(db);
    expect(records.certificates).toHaveLength(1);
    expect(records.certificates[0]?.name).toBe("仅证书");
    expect(records.performances).toEqual([]);
  } finally {
    db.close();
  }
});
