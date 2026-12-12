import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test } from "vitest";
import { saveLibraryCertificate } from "../../apps/desktop/src/main/modules/library/certificates";
import { saveLibraryProfile } from "../../apps/desktop/src/main/modules/library/company-profile";
import { configureLibraryPath } from "../../apps/desktop/src/main/modules/library/library-location";
import { saveLibraryPerformance } from "../../apps/desktop/src/main/modules/library/performances";
import { readFactDraftBasis } from "../../apps/desktop/src/main/modules/facts/fact-draft-basis";
import { prepareWritingProject } from "./support/writing-project";

let root: string;
let libraryFile: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "fact-draft-library-"));
  libraryFile = join(root, "library", "library.db");
});
afterEach(() => {
  configureLibraryPath(null);
  rmSync(root, { recursive: true, force: true });
});

function basisOf(folder: string) {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readFactDraftBasis(db);
  } finally {
    db.close();
  }
}

function seedLibrary() {
  expect(
    saveLibraryProfile(libraryFile, {
      name: "杭州城市照明工程有限公司",
      legalRepresentative: null,
      address: "杭州市西湖区文三路 1 号",
      contactPerson: null,
    }),
  ).toMatchObject({ status: "saved" });
  expect(
    saveLibraryCertificate(libraryFile, {
      name: "城市及道路照明工程专业承包一级",
      number: "D235001",
      issuer: "浙江省住房和城乡建设厅",
      validFrom: "2023-07-01",
      validUntil: "2028-06-30",
      category: "施工资质",
      imageAssetIds: [],
      notes: "联系电话：13900139000",
    }),
  ).toMatchObject({ status: "saved" });
  expect(
    saveLibraryPerformance(libraryFile, {
      projectName: "西湖区路灯改造",
      clientName: "西湖区城管局",
      amountWan: 1200,
      completedAt: "2024-06",
      role: "总承包",
      proofAssetIds: [],
      description: "营业收入：5000 万元",
    }),
  ).toMatchObject({ status: "saved" });
}

test("资信库摘要进入事实起草材料，编号、联系方式与财务值不进", async () => {
  const project = await prepareWritingProject();
  try {
    seedLibrary();
    configureLibraryPath(libraryFile);
    const basis = basisOf(project.folder);
    if (basis.status !== "ready") throw new Error("样本依据应已就绪");
    const material = JSON.parse(basis.materialJson);
    expect(material.library).toEqual({
      company: { name: "杭州城市照明工程有限公司" },
      certificates: [
        {
          name: "城市及道路照明工程专业承包一级",
          category: "施工资质",
        },
      ],
      performances: [{ projectName: "西湖区路灯改造", completedAt: "2024-06" }],
    });
    expect(basis.materialJson).not.toContain("D235001");
    expect(basis.materialJson).not.toContain("13900139000");
    expect(basis.materialJson).not.toContain("5000 万元");
    expect(basis.materialJson).not.toContain("1200");
    expect(basis.materialJson).not.toContain("联系人");
    expect(basis.librarySummary).toEqual({
      company: true,
      certificates: 1,
      performances: 1,
    });
  } finally {
    project.cleanup();
  }
});

test("资信库变化使旧候选失效，没有资料库时材料照常准备", async () => {
  const project = await prepareWritingProject();
  try {
    configureLibraryPath(libraryFile);
    const empty = basisOf(project.folder);
    if (empty.status !== "ready") throw new Error("没有资料库也应可起草");
    expect(JSON.parse(empty.materialJson).library).toEqual({
      company: null,
      certificates: [],
      performances: [],
    });
    expect(empty.librarySummary).toEqual({
      company: false,
      certificates: 0,
      performances: 0,
    });

    seedLibrary();
    const seeded = basisOf(project.folder);
    if (seeded.status !== "ready") throw new Error("有资料库也应可起草");
    expect(seeded.basisKey).not.toBe(empty.basisKey);

    expect(
      saveLibraryProfile(libraryFile, {
        name: "杭州城市照明集团",
        legalRepresentative: null,
        address: "杭州市西湖区文三路 1 号",
        contactPerson: null,
      }),
    ).toMatchObject({ status: "saved" });
    const renamed = basisOf(project.folder);
    if (renamed.status !== "ready") throw new Error("改名后应可起草");
    expect(JSON.parse(renamed.materialJson).library.company).toEqual({
      name: "杭州城市照明集团",
    });
    expect(renamed.basisKey).not.toBe(seeded.basisKey);
  } finally {
    project.cleanup();
  }
});
