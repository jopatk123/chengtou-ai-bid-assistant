import {
  confirmPricing,
  savePricingItem,
} from "../../apps/desktop/src/main/modules/business/business-pricing";
import {
  technicalAnalysisKeys,
  type AnalysisConfirmation,
} from "@chengtou/contracts";
import {
  confirmAnalysis,
  editProjectInfo,
} from "../../apps/desktop/src/main/modules/analysis/analysis-results";
import { randomUUID } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import JSZip from "jszip";
import { expect, test, vi } from "vitest";
import { buildBusinessFilledDraft } from "../../apps/desktop/src/main/modules/business/business-fill-docx";
import type { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
import { TextModelSettingsStore } from "../../apps/desktop/src/main/infra/config/text-model-settings";
import { withProject } from "../../apps/desktop/src/main/infra/db/project-transaction";
import {
  readBusinessFill,
  resolveBusinessAuthorities,
  setBusinessFieldNa,
  setBusinessFieldValue,
} from "../../apps/desktop/src/main/modules/business/business-fill";
import {
  BUSINESS_RULE_TABLE_UNAVAILABLE,
  RULE_TABLE_FILL_REASON,
} from "../../apps/desktop/src/main/modules/business/business-rule-tables";
import { BusinessFillRunner } from "../../apps/desktop/src/main/modules/business/business-fill-runner";
import { addLibraryAssets } from "../../apps/desktop/src/main/modules/library/assets";
import { saveLibraryCertificate } from "../../apps/desktop/src/main/modules/library/certificates";
import { saveLibraryProfile } from "../../apps/desktop/src/main/modules/library/company-profile";
import { configureLibraryPath } from "../../apps/desktop/src/main/modules/library/library-location";
import { saveLibraryPerformance } from "../../apps/desktop/src/main/modules/library/performances";
import {
  confirmTemplate,
  reopenTemplate,
  updateTemplateField,
} from "../../apps/desktop/src/main/modules/template/template-field-edit";
import { importTemplateDraft } from "../../apps/desktop/src/main/modules/template/template-import";
import { readTemplateSummary } from "../../apps/desktop/src/main/modules/template/template-read";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { writeTemplateDraft } from "./support/template-draft";

type Project = Awaited<ReturnType<typeof setup>>;

async function setup(
  labels: string[] = ["项目编号", "投标人名称", "致函单位"],
  draftOptions: { tableDataRows?: number } = {},
  mode: "full" | "business" = "full",
) {
  const root = mkdtempSync(join(tmpdir(), "bid-business-fill-"));
  const libraryFile = join(root, "library.db");
  configureLibraryPath(libraryFile);
  const savedProfile = saveLibraryProfile(libraryFile, {
    name: "测试建设集团",
    legalRepresentative: "张三",
    address: "福州市鼓楼区",
    contactPerson: null,
  });
  if (savedProfile.status !== "saved")
    throw new Error("资信库企业信息保存失败");

  const store = new ProjectStore(root);
  const { id } = store.create(
    mode === "business" ? "独立商务标" : "完整投标",
    undefined,
    mode,
  );
  const folder = join(root, id);
  const draft = join(root, "底稿.docx");
  await writeTemplateDraft(draft, labels, draftOptions);
  await importTemplateDraft(folder, draft);

  // 招标固定信息：已确认解析结果里的项目编号。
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
      `INSERT INTO analysis_result(item_key,version,scope_version,payload_json,error,created_at) VALUES(?,1,1,?,NULL,?)`,
    ).run(key, JSON.stringify(payload), now);
  }
  db.exec("COMMIT");
  db.close();
  confirmAnalysis(folder, { scopeVersion: 1, versions });

  const config = new TextModelSettingsStore(join(root, "test-config"));
  const empty = config.read();
  if (empty.status !== "empty") throw new Error("配置应从空值开始");
  const saved = config.save({
    expectedRevision: empty.revision,
    model: {
      baseUrl: "https://model.invalid/v1",
      model: "test-model",
      jsonMode: true,
      timeoutMs: 1000,
    },
    apiKey: "development-key",
  });
  if (saved.status !== "saved") throw new Error("测试配置保存失败");
  return {
    root,
    folder,
    config,
    settingsRevision: saved.settings.revision,
    cleanup: () => {
      configureLibraryPath(null);
      rmSync(root, { recursive: true, force: true });
    },
  };
}

function ok(values: unknown[]): Awaited<ReturnType<typeof completeText>> {
  return {
    ok: true,
    content: JSON.stringify({ values }),
    elapsedMs: 12,
    usage: { inputTokens: 10, outputTokens: 20 },
  };
}

function runner(
  project: Project,
  send: ReturnType<typeof vi.fn<typeof completeText>>,
) {
  return new BusinessFillRunner(project.config, send);
}

function request(project: Project, reviewKey: string) {
  return {
    runId: randomUUID(),
    reviewKey,
    settingsRevision: project.settingsRevision,
  };
}

function field(folder: string, name: string) {
  const found = readTemplateSummary(folder)!.fields.find(
    (item) => item.name === name,
  );
  if (!found) throw new Error(`找不到字段 ${name}`);
  return found;
}

const SAFETY_NO = "（闽）JZ安许证字[2023]0018";
const EXPIRED_NO = "（闽）JZ安许证字[2018]9901";
const BINJIANG_CLIENT = "杭州市滨江区城市建设发展有限公司";
const BINJIANG_AMOUNT = 1860;
const CREDENTIAL_FIELDS = [
  "安全生产许可证编号",
  "滨江工程业绩委托单位",
  "滨江工程业绩合同金额（万元）",
  "安全生产许可证复印件",
  "滨江工程业绩证明材料",
] as const;

function filled(folder: string, name: string) {
  const found = readBusinessFill(folder).values.find(
    (item) => item.name === name,
  );
  if (!found) throw new Error(`找不到回填字段 ${name}`);
  return found;
}

function resolveLocal(folder: string) {
  withProject(folder, (db) => resolveBusinessAuthorities(folder, db));
}

function importUnrelatedAsset(
  root: string,
  libraryFile: string,
  fileName: string,
  fixture: string,
  kind: "资质证书" | "业绩证明",
) {
  const source = join(root, "asset-source");
  mkdirSync(source, { recursive: true });
  const path = join(source, fileName);
  copyFileSync(resolve(fixture), path);
  const result = addLibraryAssets(libraryFile, {
    kind,
    tags: [],
    paths: [path],
  });
  if (result.status !== "imported") throw new Error(`导入 ${fileName} 失败`);
  return {
    id: result.assets[0].id,
    name: result.assets[0].name,
    bytes: readFileSync(path),
  };
}

function saveCertificate(
  libraryFile: string,
  request: Parameters<typeof saveLibraryCertificate>[1],
) {
  const saved = saveLibraryCertificate(libraryFile, request);
  if (saved.status !== "saved") throw new Error("证书保存失败");
  return saved.certificate;
}

function savePerformance(
  libraryFile: string,
  request: Parameters<typeof saveLibraryPerformance>[1],
) {
  const saved = saveLibraryPerformance(libraryFile, request);
  if (saved.status !== "saved") throw new Error("业绩保存失败");
  return saved.performance;
}

function expectMaterialOmitsCredential(
  prepared: ReturnType<BusinessFillRunner["material"]>,
  secrets: string[],
) {
  if (prepared.status !== "ready") throw new Error("材料应就绪");
  expect(prepared.data.fields.map((item) => item.name)).toEqual(["致函单位"]);
  const blob = [
    ...prepared.data.fields.map(
      (item) => `${item.name}\n${item.context ?? ""}`,
    ),
    ...prepared.data.authorities.map((item) => `${item.label}\n${item.value}`),
  ].join("\n");
  for (const name of CREDENTIAL_FIELDS) expect(blob).not.toContain(name);
  for (const secret of secrets) expect(blob).not.toContain(secret);
}

test("未确认字段清单时拒绝回填，确认后按权威数据优先级取值", async () => {
  const project = await setup();
  try {
    const send = vi.fn<typeof completeText>().mockResolvedValue(ok([]));
    const fill = runner(project, send);
    expect(fill.material(project.folder).status).toBe("blocked");
    expect(
      await fill.run(project.folder, request(project, "a".repeat(64))),
    ).toEqual({ status: "template_unconfirmed" });
    expect(send).not.toHaveBeenCalled();

    confirmTemplate(project.folder);
    const prepared = fill.material(project.folder);
    expect(prepared.status).toBe("ready");
    if (prepared.status !== "ready") throw new Error("材料应就绪");
    // 项目编号来自招标文件、投标人名称来自资信库，只有致函单位要问模型。
    expect(prepared.data.fields.map((item) => item.name)).toEqual(["致函单位"]);
    expect(
      prepared.data.authorities.some((a) => a.value === "CT-2026-001"),
    ).toBe(true);

    const result = await fill.run(
      project.folder,
      request(project, prepared.reviewKey),
    );
    expect(result).toMatchObject({ status: "stored" });
    const state = readBusinessFill(project.folder);
    expect(state.stats.total).toBe(3);
    expect(state.authorityResolved).toBeGreaterThanOrEqual(2);
    expect(state.values.find((item) => item.name === "项目编号")).toMatchObject(
      { value: "CT-2026-001", source: "tender", status: "filled" },
    );
    expect(
      state.values.find((item) => item.name === "投标人名称"),
    ).toMatchObject({
      value: "测试建设集团",
      source: "credential",
      status: "filled",
    });
  } finally {
    project.cleanup();
  }
});

test("AI 只给材料内字段的候选值，无法确定时写入原因并进人工事项", async () => {
  const project = await setup();
  try {
    confirmTemplate(project.folder);
    const target = field(project.folder, "致函单位");
    const send = vi
      .fn<typeof completeText>()
      .mockResolvedValue(ok([{ id: target.id, value: "福州市城投集团" }]));
    const fill = runner(project, send);
    const prepared = fill.material(project.folder);
    if (prepared.status !== "ready") throw new Error("材料应就绪");
    const result = await fill.run(
      project.folder,
      request(project, prepared.reviewKey),
    );
    expect(result).toMatchObject({
      status: "stored",
      run: { status: "completed", applied: 1 },
    });
    expect(send.mock.calls[0][1][1].content).toContain("致函单位");
    const state = readBusinessFill(project.folder);
    expect(state.values.find((item) => item.name === "致函单位")).toMatchObject(
      {
        value: "福州市城投集团",
        source: "ai",
        status: "filled",
      },
    );
    expect(state.manual).toHaveLength(0);
    expect(state.suggestions).toBe("current");

    // 模型明确给不出值时留原因，不留空也不静默丢弃。
    const again = new BusinessFillRunner(
      project.config,
      vi
        .fn<typeof completeText>()
        .mockResolvedValue(
          ok([{ id: target.id, value: null, reason: "招标文件未写明" }]),
        ),
    );
    setBusinessFieldValue(project.folder, target.id, null);
    reopenTemplate(project.folder);
    expect(() =>
      setBusinessFieldValue(project.folder, target.id, "越过确认"),
    ).toThrow(/确认/);
    updateTemplateField(project.folder, target.id, { name: "收件单位" });
    confirmTemplate(project.folder);
    const next = again.material(project.folder);
    expect(next.status).toBe("ready");
    if (next.status !== "ready") throw new Error("材料应就绪");
    await again.run(project.folder, request(project, next.reviewKey));
    const after = readBusinessFill(project.folder);
    expect(after.values.find((item) => item.name === "收件单位")).toMatchObject(
      {
        status: "unresolved",
        unresolvedReason: "招标文件未写明",
      },
    );
    expect(after.manual.map((item) => item.reason)).toContain("招标文件未写明");
  } finally {
    project.cleanup();
  }
});

test("回复里有材料外字段时整批作废，字段值不被改动", async () => {
  const project = await setup();
  try {
    confirmTemplate(project.folder);
    const send = vi
      .fn<typeof completeText>()
      .mockResolvedValue(ok([{ id: "编造的字段", value: "不该写入" }]));
    const fill = runner(project, send);
    const prepared = fill.material(project.folder);
    if (prepared.status !== "ready") throw new Error("材料应就绪");
    const result = await fill.run(
      project.folder,
      request(project, prepared.reviewKey),
    );
    expect(result).toMatchObject({
      status: "stored",
      run: {
        status: "failed",
        failure: { phase: "output", reason: "unknown_field" },
      },
    });
    expect(
      readBusinessFill(project.folder).values.find(
        (item) => item.name === "致函单位",
      )?.value,
    ).toBeUndefined();
  } finally {
    project.cleanup();
  }
});

test("模型返回前改成人工值，写回时不再覆盖", async () => {
  const project = await setup();
  try {
    confirmTemplate(project.folder);
    let resolve!: (value: Awaited<ReturnType<typeof completeText>>) => void;
    const pending = new Promise<Awaited<ReturnType<typeof completeText>>>(
      (done) => (resolve = done),
    );
    const fill = runner(
      project,
      vi.fn<typeof completeText>().mockReturnValue(pending),
    );
    const prepared = fill.material(project.folder);
    if (prepared.status !== "ready") throw new Error("材料应就绪");
    const target = field(project.folder, "致函单位");
    const running = fill.run(
      project.folder,
      request(project, prepared.reviewKey),
    );
    setBusinessFieldValue(project.folder, target.id, "运行中核实的致函单位");
    resolve(
      ok([
        {
          id: target.id,
          value: "模型后到的候选",
        },
      ]),
    );
    await running;
    expect(
      readBusinessFill(project.folder).values.find(
        (item) => item.fieldId === target.id,
      ),
    ).toMatchObject({
      value: "运行中核实的致函单位",
      source: "user",
    });
  } finally {
    project.cleanup();
  }
});

test("人工改值优先级最高，重跑权威取值与回填都不覆盖", async () => {
  const project = await setup();
  try {
    confirmTemplate(project.folder);
    const target = field(project.folder, "投标人名称");
    setBusinessFieldValue(project.folder, target.id, "人工核实的公司名称");
    const state = readBusinessFill(project.folder);
    expect(
      state.values.find((item) => item.fieldId === target.id),
    ).toMatchObject({
      value: "人工核实的公司名称",
      source: "user",
      status: "filled",
    });

    const fill = runner(
      project,
      vi.fn<typeof completeText>().mockResolvedValue(
        ok([
          {
            id: field(project.folder, "致函单位").id,
            value: "福州市城投集团",
          },
        ]),
      ),
    );
    const prepared = fill.material(project.folder);
    if (prepared.status !== "ready") throw new Error("材料应就绪");
    await fill.run(project.folder, request(project, prepared.reviewKey));
    // 再跑一次：幂等，用户值仍在。
    await fill.run(project.folder, request(project, prepared.reviewKey));
    expect(
      readBusinessFill(project.folder).values.find(
        (item) => item.fieldId === target.id,
      )?.value,
    ).toBe("人工核实的公司名称");
    expect(readBusinessFill(project.folder).suggestions).toBe("current");
  } finally {
    project.cleanup();
  }
});

test("签章位不伪装成已填，集中进人工事项清单", async () => {
  const project = await setup(["项目编号", "盖章"]);
  try {
    confirmTemplate(project.folder);
    const fill = runner(
      project,
      vi.fn<typeof completeText>().mockResolvedValue(ok([])),
    );
    expect(fill.material(project.folder).status).toBe("blocked");
    const seal = field(project.folder, "盖章");
    const state = readBusinessFill(project.folder);
    expect(seal.signature).toBe(true);
    expect(state.manual.map((item) => item.name)).toContain("盖章");
    const sealValue = state.values.find((item) => item.name === "盖章");
    expect(sealValue?.status).toBe("pending");
    expect(sealValue?.source).toBeUndefined();
  } finally {
    project.cleanup();
  }
});

test("逐章统计含空章节，审核时标不适用给理由，撤销后回到待处理", async () => {
  const project = await setup();
  try {
    confirmTemplate(project.folder);
    const target = field(project.folder, "致函单位");
    setBusinessFieldValue(project.folder, target.id, "福州市城投集团");
    const before = readBusinessFill(project.folder);
    // 底稿切成「封面与前置 / 投标函 / 法定代表人身份证明」，字段都在前置章。
    expect(before.chapters.map((item) => item.title)).toEqual([
      "封面与前置",
      "投标函",
      "法定代表人身份证明",
    ]);
    expect(before.chapters[0]).toMatchObject({ total: 3, filled: 1, na: 0 });
    expect(before.chapters[0].pending).toBe(2);
    // 没有字段的章节也要出现在按章分页的清单里。
    expect(before.chapters.slice(1).every((item) => item.total === 0)).toBe(
      true,
    );

    const marked = setBusinessFieldNa(
      project.folder,
      target.id,
      "本项目不要求",
    );
    const markedValue = marked.values.find(
      (item) => item.fieldId === target.id,
    );
    expect(markedValue).toMatchObject({
      status: "na",
      naReason: "本项目不要求",
    });
    expect(markedValue?.value).toBeUndefined();
    expect(markedValue?.source).toBeUndefined();
    expect(marked.stats.na).toBe(1);
    expect(marked.chapters[0]).toMatchObject({ filled: 0, na: 1, pending: 2 });
    expect(marked.manual.map((item) => item.name)).not.toContain("致函单位");
    // 撤销要回到待处理，让权威取值或 AI 候选重新有机会填。
    const reopened = setBusinessFieldNa(project.folder, target.id, null);
    expect(
      reopened.values.find((item) => item.fieldId === target.id),
    ).toMatchObject({ status: "pending" });
    expect(reopened.stats.na).toBe(0);
    expect(() => setBusinessFieldNa(project.folder, target.id, "  ")).toThrow(
      /不适用原因/,
    );
    expect(() =>
      setBusinessFieldNa(project.folder, "不存在的字段", "理由"),
    ).toThrow(/字段不存在/);
  } finally {
    project.cleanup();
  }
});

test("未确认字段清单时不让审核界面标不适用", async () => {
  const project = await setup(["项目编号"]);
  try {
    const target = field(project.folder, "项目编号");
    expect(() =>
      setBusinessFieldNa(project.folder, target.id, "无需填写"),
    ).toThrow(/字段清单尚未确认/);
  } finally {
    project.cleanup();
  }
});

test("运行中任务计入活动统计，取消后不落库", async () => {
  const project = await setup();
  try {
    confirmTemplate(project.folder);
    let resolve!: (value: Awaited<ReturnType<typeof completeText>>) => void;
    const promise = new Promise<Awaited<ReturnType<typeof completeText>>>(
      (done) => (resolve = done),
    );
    const send = vi.fn<typeof completeText>().mockReturnValue(promise);
    const fill = runner(project, send);
    const prepared = fill.material(project.folder);
    if (prepared.status !== "ready") throw new Error("材料应就绪");
    const req = request(project, prepared.reviewKey);
    const running = fill.run(project.folder, req);
    expect(fill.list(project.folder).map((item) => item.status)).toEqual([
      "running",
    ]);
    expect(fill.cancel(project.folder, req.runId)).toBe(true);
    resolve(
      ok([
        {
          id: field(project.folder, "致函单位").id,
          value: "福州市城投集团",
        },
      ]),
    );
    expect(await running).toMatchObject({
      status: "stored",
      run: { status: "cancelled" },
    });
    expect(
      readBusinessFill(project.folder).values.find(
        (item) => item.name === "致函单位",
      )?.value,
    ).toBeUndefined();
  } finally {
    project.cleanup();
  }
});

test("以空白底稿幂等回填出带值 DOCX，签章位与不适用按口径处理", async () => {
  const project = await setup(["项目编号", "投标人名称", "致函单位", "盖章"]);
  try {
    confirmTemplate(project.folder);
    setBusinessFieldValue(
      project.folder,
      field(project.folder, "致函单位").id,
      "福州市城投集团",
    );
    setBusinessFieldNa(
      project.folder,
      field(project.folder, "投标人名称").id,
      "本项目不要求",
    );
    const blankPath = join(project.folder, "template", "v1", "blank.docx");
    const blankBefore = readFileSync(blankPath);

    const result = await buildBusinessFilledDraft(project.folder);
    expect(result.status).toBe("written");
    expect(result.path).toBe(join("template", "v1", "filled.docx"));
    expect(result.filled).toBe(1);
    expect(result.na).toBe(1);
    expect(result.skipped.map((item) => item.name)).toContain("盖章");
    expect(result.skipped.map((item) => item.name)).toContain("项目编号");

    const path = join(project.folder, result.path);
    const bytes = readFileSync(path);
    const zip = await JSZip.loadAsync(bytes);
    const document = await zip.file("word/document.xml")!.async("string");
    expect(document).toContain("福州市城投集团");
    expect(document).toContain("不适用（本项目不要求）");
    // 签章位不伪造值，也不因为已填字段而把别的位置写坏。
    expect(document).toContain("盖章：");
    expect(document).not.toContain("已盖章");
    // 原空白底稿一个字节都没动。
    expect(readFileSync(blankPath).equals(blankBefore)).toBe(true);
    // 再跑一次：从空白底稿重新生成，结果字节一致。
    await buildBusinessFilledDraft(project.folder);
    expect(readFileSync(path).equals(bytes)).toBe(true);
  } finally {
    project.cleanup();
  }
});

test("独立商务标生成回填底稿后完成导出步骤，重开清单后待重新生成", async () => {
  const project = await setup(
    ["项目编号", "投标人名称", "致函单位"],
    {},
    "business",
  );
  try {
    confirmTemplate(project.folder);
    const store = new ProjectStore(project.root);
    const status = () => store.list()[0]?.steps;
    expect(status()?.writing).toBe("not_started");
    expect(status()?.export).toBe("not_started");
    setBusinessFieldValue(
      project.folder,
      field(project.folder, "致函单位").id,
      "福州市城投集团",
    );
    expect(status()?.writing).toBe("in_progress");
    expect(status()?.export).toBe("not_started");
    await buildBusinessFilledDraft(project.folder);
    expect(status()?.export).toBe("completed");
    reopenTemplate(project.folder);
    expect(status()?.export).toBe("stale");
    expect(status()?.writing).toBe("stale");
  } finally {
    project.cleanup();
  }
});

test("字段清单未确认时拒绝生成回填底稿", async () => {
  const project = await setup(["项目编号"]);
  try {
    await expect(buildBusinessFilledDraft(project.folder)).rejects.toThrow(
      /字段清单尚未确认/,
    );
  } finally {
    project.cleanup();
  }
});

test("项目编号只取当前已确认版本，支持人工编辑后的解析结果", async () => {
  const project = await setup();
  try {
    const { folder } = project;
    confirmTemplate(folder);
    const fill = runner(project, vi.fn<typeof completeText>());
    editProjectInfo(folder, {
      scopeVersion: 1,
      resultVersion: 1,
      values: ["CT-002"],
    });
    const waiting = fill.material(folder);
    if (waiting.status !== "ready") throw new Error("材料应就绪");
    expect(waiting.data.authorities.some((a) => a.label === "项目编号")).toBe(
      false,
    );
    const versions = Object.fromEntries(
      technicalAnalysisKeys.map((key) => [key, key === "projectInfo" ? 2 : 1]),
    ) as AnalysisConfirmation["versions"];
    confirmAnalysis(folder, { scopeVersion: 1, versions });
    const fresh = fill.material(folder);
    if (fresh.status !== "ready") throw new Error("材料应就绪");
    expect(fresh.data.authorities).toContainEqual(
      expect.objectContaining({ label: "项目编号", value: "CT-002" }),
    );
  } finally {
    project.cleanup();
  }
});

test("重放已完成请求及补填未决项都保留已有候选，签章和人工字段跳过直取", async () => {
  const project = await setup([
    "投标人（盖章）",
    "项目编号",
    "致函单位",
    "备注",
  ]);
  try {
    const { folder } = project;
    updateTemplateField(folder, field(folder, "项目编号").id, {
      fillBy: "manual",
    });
    confirmTemplate(folder);
    const first = field(folder, "致函单位").id,
      second = field(folder, "备注").id;
    const send = vi
      .fn<typeof completeText>()
      .mockResolvedValueOnce(
        ok([
          { id: first, value: "甲方" },
          { id: second, value: null, reason: "不详" },
        ]),
      )
      .mockResolvedValueOnce(ok([{ id: second, value: "补充" }]));
    const fill = runner(project, send);
    const req = request(project, fill.read(folder).reviewKey!);
    expect(await fill.run(folder, req)).toMatchObject({
      run: { status: "completed" },
    });
    await fill.run(folder, req);
    expect(fill.read(folder).values.map((v) => v.value)).toEqual([
      undefined,
      undefined,
      "甲方",
      undefined,
    ]);
    reopenTemplate(folder);
    confirmTemplate(folder);
    expect(
      await fill.run(folder, request(project, fill.read(folder).reviewKey!)),
    ).toMatchObject({ run: { status: "completed" } });
    expect(fill.read(folder).values.map((v) => v.value)).toEqual([
      undefined,
      undefined,
      "甲方",
      "补充",
    ]);
    expect(send).toHaveBeenCalledTimes(2);
    const replacement = join(project.root, "新底稿.docx");
    await writeTemplateDraft(replacement, ["项目编号"]);
    await importTemplateDraft(folder, replacement);
    confirmTemplate(folder);
    expect(fill.read(folder)).toMatchObject({
      latest: null,
      suggestions: "none",
      reviewKey: null,
    });
    expect(fill.list(folder)).toHaveLength(2);
  } finally {
    project.cleanup();
  }
});

test("表格空单元格按列写入且可幂等重生成", async () => {
  const project = await setup(["项目编号"], { tableDataRows: 1 });
  try {
    const { folder } = project;
    confirmTemplate(folder);
    const nameField = field(folder, "姓名");
    const titleField = field(folder, "职务");
    expect(nameField.context).toContain("姓名 | 职务 · 姓名（第 1 行）");
    setBusinessFieldValue(folder, nameField.id, "李四");
    setBusinessFieldValue(folder, titleField.id, "项目经理");
    const first = await buildBusinessFilledDraft(folder);
    expect(first.filled).toBeGreaterThanOrEqual(2);
    const path = join(folder, first.path);
    const bytes = readFileSync(path);
    const zip = await JSZip.loadAsync(bytes);
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(xml).toContain("李四");
    expect(xml).toContain("项目经理");
    // 值落在表格单元格里，而不是标题段落后面。
    expect(xml).toMatch(/<w:tbl>[\s\S]*李四[\s\S]*项目经理[\s\S]*<\/w:tbl>/);
    await buildBusinessFilledDraft(folder);
    expect(readFileSync(path).equals(bytes)).toBe(true);
  } finally {
    project.cleanup();
  }
});

test("同章重复字段留白也占位，人工签章备注和附件说明不写入正文", async () => {
  const project = await setup(["联系人", "联系人", "盖章", "营业执照"]);
  try {
    const { folder } = project;
    const [, second, seal, asset] = confirmTemplate(folder).fields;
    setBusinessFieldValue(folder, second.id, "第二人");
    setBusinessFieldValue(folder, seal.id, "已盖章");
    setBusinessFieldValue(folder, asset.id, "已附图片");
    const result = await buildBusinessFilledDraft(folder);
    expect(result.filled).toBe(1);
    expect(result.skipped.map((f) => f.name)).toEqual([
      "联系人",
      "盖章",
      "营业执照",
    ]);
    const bytes = readFileSync(join(folder, result.path));
    const zip = await JSZip.loadAsync(bytes);
    const xml = await zip.file("word/document.xml")!.async("string");
    const matches = xml.split("</w:p>").filter((p) => p.includes("联系人"));
    expect(matches[0]).not.toContain("第二人");
    expect(matches[1]).toContain("第二人");
    expect(xml).not.toMatch(/已盖章|已附图片/);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2032-01-01"));
    await buildBusinessFilledDraft(folder);
    expect(readFileSync(join(folder, result.path)).equals(bytes)).toBe(true);
  } finally {
    vi.useRealTimers();
    project.cleanup();
  }
});

test("共用的项目名称只问模型一次，写回到所有 Word 位置", async () => {
  const project = await setup(["项目名称", "项目名称"]);
  try {
    confirmTemplate(project.folder);
    const send = vi.fn<typeof completeText>();
    const fill = runner(project, send);
    const material = fill.material(project.folder);
    if (material.status !== "ready") throw new Error("材料未就绪");
    expect(material.data.fields).toHaveLength(1);
    send.mockResolvedValue(
      ok([{ id: material.data.fields[0].id, value: "共用项目名称" }]),
    );
    await fill.run(project.folder, request(project, material.reviewKey));
    const result = await buildBusinessFilledDraft(project.folder);
    expect(result).toMatchObject({ filled: 2 });
    const zip = await JSZip.loadAsync(
      readFileSync(join(project.folder, "template", "v1", "filled.docx")),
    );
    expect(
      (await zip.file("word/document.xml")!.async("string")).match(
        /共用项目名称/g,
      ),
    ).toHaveLength(2);
  } finally {
    project.cleanup();
  }
});

test("确认报价同步总价及大写，变价只撤回自动值，不动人工与限价", async () => {
  const project = await setup([
    "投标总价",
    "投标总价（大写）",
    "最高限价",
    "投标总价（万元）",
  ]);
  try {
    const { folder } = project;
    confirmTemplate(folder);
    const { items } = savePricingItem(folder, {
      name: "巡检",
      quantity: "2",
      unitPrice: "50",
    });
    confirmPricing(folder);
    const values = () => readBusinessFill(folder).values;
    expect(values().map((row) => row.value)).toEqual([
      "100.00",
      "壹佰元整",
      undefined,
      undefined,
    ]);
    setBusinessFieldValue(folder, values()[0].fieldId, "人工核对");
    savePricingItem(folder, {
      id: items[0].id,
      name: "巡检",
      quantity: "3",
      unitPrice: "50",
    });
    expect(values().map((row) => row.value)).toEqual([
      "人工核对",
      undefined,
      undefined,
      undefined,
    ]);
    confirmPricing(folder);
    expect(values().map((row) => row.value)).toEqual([
      "人工核对",
      "壹佰伍拾元整",
      undefined,
      undefined,
    ]);
  } finally {
    project.cleanup();
  }
});

test("规则字段在完整标提示编制规则表，独立商务标改为提醒人工核对商务表格", async () => {
  const full = await setup(["偏离对照"]);
  try {
    updateTemplateField(full.folder, field(full.folder, "偏离对照").id, {
      fillBy: "rule",
    });
    confirmTemplate(full.folder);
    withProject(full.folder, (db) =>
      resolveBusinessAuthorities(full.folder, db),
    );
    expect(
      readBusinessFill(full.folder).values.find(
        (item) => item.name === "偏离对照",
      ),
    ).toMatchObject({
      status: "unresolved",
      unresolvedReason: RULE_TABLE_FILL_REASON,
    });
  } finally {
    full.cleanup();
  }

  const business = await setup(["偏离对照"], {}, "business");
  try {
    updateTemplateField(
      business.folder,
      field(business.folder, "偏离对照").id,
      { fillBy: "rule" },
    );
    confirmTemplate(business.folder);
    withProject(business.folder, (db) =>
      resolveBusinessAuthorities(business.folder, db),
    );
    const value = readBusinessFill(business.folder).values.find(
      (item) => item.name === "偏离对照",
    );
    expect(value).toMatchObject({
      status: "unresolved",
      unresolvedReason: BUSINESS_RULE_TABLE_UNAVAILABLE,
    });
    expect(value?.unresolvedReason).not.toContain("规则表面板");
    expect(value?.unresolvedReason).not.toContain("不适用");
    expect(
      readBusinessFill(business.folder).manual.map((item) => item.reason),
    ).toContain(BUSINESS_RULE_TABLE_UNAVAILABLE);
  } finally {
    business.cleanup();
  }
});

test("再次回填不破坏已采纳候选、手工值、报价、签章与不适用，未采纳 AI 让位权威", async () => {
  const project = await setup([
    "项目名称",
    "项目名称",
    "项目编号",
    "投标人名称",
    "投标人名称",
    "致函单位",
    "联系人",
    "备注",
    "盖章",
    "投标总价",
    "投标总价（大写）",
  ]);
  try {
    const { folder } = project;
    confirmTemplate(folder);
    withProject(folder, (db) => resolveBusinessAuthorities(folder, db));
    const names = readTemplateSummary(folder)!.fields.filter(
      (item) => item.name === "投标人名称",
    );
    const titles = readTemplateSummary(folder)!.fields.filter(
      (item) => item.name === "项目名称",
    );
    expect(names).toHaveLength(2);
    expect(titles).toHaveLength(2);
    expect(names.every((item) => item.sharedGroupKey)).toBe(true);
    expect(titles.every((item) => item.sharedGroupKey)).toBe(true);

    const send = vi.fn<typeof completeText>();
    const fill = runner(project, send);
    const first = fill.material(folder);
    if (first.status !== "ready") throw new Error("材料应就绪");
    expect(first.data.fields.map((item) => item.name).sort()).toEqual([
      "备注",
      "联系人",
      "致函单位",
      "项目名称",
    ]);
    const idOf = (name: string) => {
      const found = first.data.fields.find((item) => item.name === name);
      if (!found) throw new Error(`材料里没有 ${name}`);
      return found.id;
    };
    send.mockResolvedValueOnce(
      ok([
        { id: idOf("项目名称"), value: "共用项目名称" },
        { id: idOf("致函单位"), value: "福州市城投集团" },
        { id: idOf("联系人"), value: "李联系人" },
        { id: idOf("备注"), value: null, reason: "招标文件未写明" },
      ]),
    );
    expect(
      await fill.run(folder, request(project, first.reviewKey)),
    ).toMatchObject({ run: { status: "completed" } });
    const beforeHuman = readBusinessFill(folder).values;
    expect(beforeHuman.find((item) => item.name === "致函单位")).toMatchObject({
      value: "福州市城投集团",
      source: "ai",
    });
    expect(
      beforeHuman.filter((item) => item.name === "项目名称"),
    ).toMatchObject([
      { value: "共用项目名称", source: "ai" },
      { value: "共用项目名称", source: "ai" },
    ]);

    const contact = field(folder, "联系人");
    setBusinessFieldValue(folder, contact.id, "李联系人");
    setBusinessFieldValue(folder, titles[0].id, "共用项目名称");
    setBusinessFieldValue(folder, names[0].id, "人工核实的公司名称");
    setBusinessFieldNa(folder, field(folder, "项目编号").id, "本项目不要求");
    savePricingItem(folder, { name: "巡检", quantity: "2", unitPrice: "50" });
    confirmPricing(folder);
    const priceId = readBusinessFill(folder).values.find(
      (item) => item.name === "投标总价",
    )!.fieldId;
    setBusinessFieldValue(folder, priceId, "人工核对");

    const now = new Date().toISOString();
    const facts = new DatabaseSync(join(folder, "project.db"));
    facts
      .prepare(
        "INSERT INTO fact_group(id,title,sort_order,version,updated_at) VALUES('g1','项目事实',1,1,?)",
      )
      .run(now);
    facts
      .prepare(
        `INSERT INTO fact_item(id,group_id,label,value_text,value_strategy,source_kind,
          source_ref_json,status,sort_order,version,updated_at)
         VALUES(?,?,?,?,'inherit','user','{}','confirmed',1,1,?)`,
      )
      .run("f-title", "g1", "项目名称", "权威项目名称", now);
    facts
      .prepare(
        `INSERT INTO fact_item(id,group_id,label,value_text,value_strategy,source_kind,
          source_ref_json,status,sort_order,version,updated_at)
         VALUES(?,?,?,?,'inherit','user','{}','confirmed',1,1,?)`,
      )
      .run("f-addressee", "g1", "致函单位", "正式采购人", now);
    facts.close();

    withProject(folder, (db) => resolveBusinessAuthorities(folder, db));
    const afterLocal = readBusinessFill(folder);
    const named = (name: string) =>
      afterLocal.values.filter((item) => item.name === name);
    expect(named("项目编号")[0]).toMatchObject({
      status: "na",
      naReason: "本项目不要求",
    });
    expect(named("项目编号")[0].value).toBeUndefined();
    expect(named("投标人名称").map((item) => item.value)).toEqual([
      "人工核实的公司名称",
      "人工核实的公司名称",
    ]);
    expect(named("投标人名称").every((item) => item.source === "user")).toBe(
      true,
    );
    expect(named("项目名称").map((item) => item.value)).toEqual([
      "共用项目名称",
      "共用项目名称",
    ]);
    expect(named("项目名称").every((item) => item.source === "user")).toBe(
      true,
    );
    expect(named("联系人")[0]).toMatchObject({
      value: "李联系人",
      source: "user",
      status: "filled",
    });
    expect(named("致函单位")[0]).toMatchObject({
      value: "正式采购人",
      source: "fact",
      status: "filled",
    });
    expect(named("备注")[0]).toMatchObject({
      status: "unresolved",
      unresolvedReason: "招标文件未写明",
    });
    expect(named("盖章")[0]).toMatchObject({ status: "pending" });
    expect(named("盖章")[0].source).toBeUndefined();
    expect(named("投标总价")[0]).toMatchObject({
      value: "人工核对",
      source: "user",
    });
    expect(named("投标总价（大写）")[0]).toMatchObject({
      value: "壹佰元整",
      source: "rule",
    });

    const second = fill.material(folder);
    if (second.status !== "ready") throw new Error("补填材料应就绪");
    expect(second.data.fields.map((item) => item.name)).toEqual(["备注"]);
    send.mockResolvedValueOnce(
      ok([{ id: second.data.fields[0].id, value: "补充说明" }]),
    );
    expect(
      await fill.run(folder, request(project, second.reviewKey)),
    ).toMatchObject({ run: { status: "completed" } });

    const afterFill = readBusinessFill(folder);
    const again = (name: string) =>
      afterFill.values.filter((item) => item.name === name);
    expect(again("项目编号")[0]).toMatchObject({
      status: "na",
      naReason: "本项目不要求",
    });
    expect(again("投标人名称").every((item) => item.source === "user")).toBe(
      true,
    );
    expect(again("投标人名称")[0].value).toBe("人工核实的公司名称");
    expect(again("项目名称").every((item) => item.source === "user")).toBe(
      true,
    );
    expect(again("项目名称")[0].value).toBe("共用项目名称");
    expect(again("联系人")[0]).toMatchObject({
      value: "李联系人",
      source: "user",
    });
    expect(again("致函单位")[0]).toMatchObject({
      value: "正式采购人",
      source: "fact",
    });
    expect(again("备注")[0]).toMatchObject({
      value: "补充说明",
      source: "ai",
    });
    expect(again("盖章")[0]).toMatchObject({ status: "pending" });
    expect(again("投标总价")[0].value).toBe("人工核对");
    expect(again("投标总价（大写）")[0].value).toBe("壹佰元整");
    expect(send).toHaveBeenCalledTimes(2);
  } finally {
    project.cleanup();
  }
});

test("资信库按明确证书和业绩名本地回填，附件不靠文件名，人工值不被刷新覆盖", async () => {
  const project = await setup([
    "安全生产许可证编号",
    "滨江工程业绩委托单位",
    "滨江工程业绩合同金额（万元）",
    "安全生产许可证复印件",
    "滨江工程业绩证明材料",
    "致函单位",
  ]);
  try {
    const { folder, root } = project;
    const libraryFile = join(root, "library.db");
    const certAsset = importUnrelatedAsset(
      root,
      libraryFile,
      "scan-a.png",
      "resources/brand/logo-mark.png",
      "资质证书",
    );
    const proofAsset = importUnrelatedAsset(
      root,
      libraryFile,
      "proof-b.png",
      "resources/brand/logo-horizontal.png",
      "业绩证明",
    );
    expect(certAsset.name).toBe("scan-a.png");
    expect(proofAsset.name).toBe("proof-b.png");

    saveCertificate(libraryFile, {
      name: "城市及道路照明工程专业承包一级",
      number: "D235001",
      issuer: "福建省住房和城乡建设厅",
      validFrom: "2023-07-01",
      validUntil: "2099-06-30",
      category: "施工资质",
      imageAssetIds: [],
      notes: null,
    });
    saveCertificate(libraryFile, {
      name: "安全生产许可证",
      number: SAFETY_NO,
      issuer: "福建省住房和城乡建设厅",
      validFrom: "2023-01-01",
      validUntil: "2099-12-31",
      category: "施工许可",
      imageAssetIds: [certAsset.id],
      notes: null,
    });
    savePerformance(libraryFile, {
      projectName: "仓山区城市道路照明设施运维服务",
      clientName: "福州市仓山区城市管理局",
      amountWan: 986,
      completedAt: "2025-03",
      role: "总承包",
      proofAssetIds: [],
      description: null,
    });
    savePerformance(libraryFile, {
      projectName: "滨江工程",
      clientName: BINJIANG_CLIENT,
      amountWan: BINJIANG_AMOUNT,
      completedAt: "2024-10",
      role: "总承包",
      proofAssetIds: [proofAsset.id],
      description: null,
    });

    expect(field(folder, "安全生产许可证复印件").kind).toBe("attachment");
    expect(field(folder, "滨江工程业绩证明材料").kind).toBe("attachment");
    expect(field(folder, "滨江工程业绩合同金额（万元）").kind).toBe("text");
    confirmTemplate(folder);

    const fill = runner(
      project,
      vi.fn<typeof completeText>().mockResolvedValue(ok([])),
    );
    expectMaterialOmitsCredential(fill.material(folder), [
      SAFETY_NO,
      BINJIANG_CLIENT,
      String(BINJIANG_AMOUNT),
      "D235001",
      "福州市仓山区城市管理局",
    ]);

    resolveLocal(folder);
    expect(filled(folder, "安全生产许可证编号")).toMatchObject({
      value: SAFETY_NO,
      source: "credential",
      status: "filled",
    });
    expect(filled(folder, "滨江工程业绩委托单位")).toMatchObject({
      value: BINJIANG_CLIENT,
      source: "credential",
      status: "filled",
    });
    expect(filled(folder, "滨江工程业绩合同金额（万元）")).toMatchObject({
      value: String(BINJIANG_AMOUNT),
      source: "credential",
      status: "filled",
    });
    expect(filled(folder, "安全生产许可证复印件")).toMatchObject({
      source: "credential",
      status: "filled",
      imageIds: [certAsset.id],
    });
    expect(filled(folder, "滨江工程业绩证明材料")).toMatchObject({
      source: "credential",
      status: "filled",
      imageIds: [proofAsset.id],
    });

    expectMaterialOmitsCredential(fill.material(folder), [
      SAFETY_NO,
      BINJIANG_CLIENT,
      String(BINJIANG_AMOUNT),
    ]);

    setBusinessFieldValue(
      folder,
      filled(folder, "安全生产许可证编号").fieldId,
      "人工核对的证号X9",
    );
    resolveLocal(folder);
    expect(filled(folder, "安全生产许可证编号")).toMatchObject({
      value: "人工核对的证号X9",
      source: "user",
      status: "filled",
    });
    expect(filled(folder, "滨江工程业绩委托单位").value).toBe(BINJIANG_CLIENT);
    expect(filled(folder, "滨江工程业绩合同金额（万元）").value).toBe(
      String(BINJIANG_AMOUNT),
    );

    const result = await buildBusinessFilledDraft(folder);
    expect(result.status).toBe("written");
    expect(result.filled).toBeGreaterThanOrEqual(5);
    const zip = await JSZip.loadAsync(readFileSync(join(folder, result.path)));
    const document = await zip.file("word/document.xml")!.async("string");
    expect(document).toContain("人工核对的证号X9");
    expect(document).not.toContain(SAFETY_NO);
    expect(document).toContain(BINJIANG_CLIENT);
    expect(document).toContain(String(BINJIANG_AMOUNT));
    expect(document).toContain("<w:drawing>");
    const media = zip.file(/word\/media\/fill-/);
    expect(media).toHaveLength(2);
    const embedded = await Promise.all(
      media.map((file) => file.async("nodebuffer")),
    );
    expect(embedded.some((bytes) => bytes.equals(certAsset.bytes))).toBe(true);
    expect(embedded.some((bytes) => bytes.equals(proofAsset.bytes))).toBe(true);
  } finally {
    project.cleanup();
  }
});

test("过期安全生产许可证不填并给出原因，阻断字段与证号不进 AI 材料", async () => {
  const project = await setup(["安全生产许可证编号", "致函单位"]);
  try {
    const { folder, root } = project;
    saveCertificate(join(root, "library.db"), {
      name: "安全生产许可证",
      number: EXPIRED_NO,
      issuer: "福建省住房和城乡建设厅",
      validFrom: "2018-01-01",
      validUntil: "2020-12-31",
      category: "施工许可",
      imageAssetIds: [],
      notes: null,
    });
    confirmTemplate(folder);

    const fill = runner(
      project,
      vi.fn<typeof completeText>().mockResolvedValue(ok([])),
    );
    expectMaterialOmitsCredential(fill.material(folder), [EXPIRED_NO]);

    resolveLocal(folder);
    const blocked = filled(folder, "安全生产许可证编号");
    expect(blocked.status).toBe("unresolved");
    expect(blocked.value).toBeUndefined();
    expect(blocked.source).toBeUndefined();
    expect(blocked.unresolvedReason).toMatch(/过期|有效期/);
    expect(
      readBusinessFill(folder).manual.some(
        (item) =>
          item.name === "安全生产许可证编号" && /过期|有效期/.test(item.reason),
      ),
    ).toBe(true);

    expectMaterialOmitsCredential(fill.material(folder), [EXPIRED_NO]);
  } finally {
    project.cleanup();
  }
});
