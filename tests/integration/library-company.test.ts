import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  getLibraryProfile,
  saveLibraryProfile,
} from "../../apps/desktop/src/main/modules/library/company-profile";
import { LIBRARY_SCHEMA_VERSION } from "../../apps/desktop/src/main/modules/library/library-schema";

let folder: string;
let file: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "chengtou-library-"));
  file = join(folder, "library", "library.db");
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const base = {
  name: "福建省二建建设集团有限公司",
  legalRepresentative: "陈建国",
  address: "福建省福州市鼓楼区五四路 158 号",
  contactPerson: "林晓峰",
  creditCode: "91350100MA2XXXXX0129",
  phone: "0591-87654321",
  email: "bid@fj2j.cn",
  bank: "中国建设银行福州五四支行",
  bankAccount: "6222000011112222",
};

type Column =
  | "company_name"
  | "credit_code"
  | "contact_phone"
  | "email"
  | "bank_account"
  | "updated_at";

/** 直接读本机资料库原值，用来确认脱敏只发生在回传层。 */
function stored(column: Column): string | null {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const value = db
      .prepare(
        `SELECT ${column} AS value FROM credential_profile WHERE id='company'`,
      )
      .get()?.value;
    return value === null || value === undefined ? null : String(value);
  } finally {
    db.close();
  }
}

function storedSnapshot(): string {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return JSON.stringify(
      db.prepare("SELECT * FROM credential_profile WHERE id='company'").get(),
    );
  } finally {
    db.close();
  }
}

test("未录入时没有企业信息，首次保存即建库并回传脱敏值", () => {
  expect(getLibraryProfile(file)).toBeNull();

  const saved = saveLibraryProfile(file, base);
  expect(saved.status).toBe("saved");
  if (saved.status !== "saved") return;
  expect(saved.profile).toMatchObject({
    name: base.name,
    legalRepresentative: base.legalRepresentative,
    address: base.address,
    contactPerson: base.contactPerson,
    creditCode: { masked: "9135************0129" },
    phone: { masked: "0591*****4321" },
    email: { masked: "***********" },
    bank: { masked: "中国建设****五四支行" },
    bankAccount: { masked: "6222********2222" },
  });
  expect(saved.profile.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  expect(JSON.stringify(saved)).not.toContain(base.creditCode);
  expect(JSON.stringify(saved)).not.toContain(base.bankAccount);

  // 原值只留在本机资料库，读取接口仍然只给脱敏值。
  expect(stored("credit_code")).toBe(base.creditCode);
  expect(stored("bank_account")).toBe(base.bankAccount);
  expect(JSON.stringify(getLibraryProfile(file))).not.toContain(
    base.bankAccount,
  );
});

test("省略保留原值、null 清除、字符串替换", () => {
  saveLibraryProfile(file, base);

  const kept = saveLibraryProfile(file, {
    ...base,
    name: "福建省二建建设集团有限公司（更名）",
    creditCode: undefined,
    phone: null,
    email: "tender@fj2j.cn",
  });
  expect(kept.status).toBe("saved");
  if (kept.status !== "saved") return;
  expect(kept.profile.name).toBe("福建省二建建设集团有限公司（更名）");
  expect(kept.profile.creditCode?.masked).toBe("9135************0129");
  expect(kept.profile.phone).toBeNull();
  expect(kept.profile.email?.masked).toBe("tend******j.cn");
  expect(stored("credit_code")).toBe(base.creditCode);
  expect(stored("contact_phone")).toBeNull();
  expect(stored("email")).toBe("tender@fj2j.cn");

  // 普通字段每次整体覆盖，空串与 null 都表示未填写。
  const cleared = saveLibraryProfile(file, {
    name: base.name,
    legalRepresentative: "",
    address: null,
    contactPerson: "  ",
  });
  expect(cleared.status).toBe("saved");
  if (cleared.status !== "saved") return;
  expect(cleared.profile.legalRepresentative).toBeNull();
  expect(cleared.profile.address).toBeNull();
  expect(cleared.profile.contactPerson).toBeNull();
  // 省略的敏感字段保持上一次的原值。
  expect(stored("bank_account")).toBe(base.bankAccount);
  expect(cleared.profile.bankAccount?.masked).toBe("6222********2222");
});

test("非法请求不写入资料库", () => {
  saveLibraryProfile(file, base);
  const before = storedSnapshot();

  for (const [request, reason] of [
    ["企业", "malformed"],
    [{ ...base, name: "  " }, "name_required"],
    [{ ...base, phone: "" }, "empty_sensitive"],
    [{ ...base, address: "址".repeat(501) }, "field_too_long"],
  ] as const) {
    expect(saveLibraryProfile(file, request)).toEqual({
      status: "invalid",
      reason,
    });
  }
  expect(storedSnapshot()).toBe(before);
});

test("资料库版本记在 library_meta；版本比程序新时拒绝打开", () => {
  saveLibraryProfile(file, base);
  const db = new DatabaseSync(file);
  try {
    expect(
      db
        .prepare("SELECT value FROM library_meta WHERE key='schema_version'")
        .get()?.value,
    ).toBe(String(LIBRARY_SCHEMA_VERSION));
    db.prepare(
      "UPDATE library_meta SET value='99' WHERE key='schema_version'",
    ).run();
  } finally {
    db.close();
  }
  expect(() => getLibraryProfile(file)).toThrow("资料库版本不受支持");
});
