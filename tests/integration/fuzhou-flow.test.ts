import {
  saveFactSheet,
  confirmFactSheet,
} from "../../apps/desktop/src/main/modules/facts/fact-sheet";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { importSource } from "../../apps/desktop/src/main/modules/ingest/project-sources";
import { convertSource } from "../../apps/desktop/src/main/modules/ingest/source-conversion";
import {
  projectScopes,
  confirmScope,
} from "../../apps/desktop/src/main/modules/project/bid-scopes";
import {
  confirmRange,
  previewRange,
} from "../../apps/desktop/src/main/modules/project/working-range";
import { confirmAnalysis } from "../../apps/desktop/src/main/modules/analysis/analysis-results";
import { runProjectInfo } from "../../apps/desktop/src/main/modules/project/project-info";
import { runProjectOverview } from "../../apps/desktop/src/main/modules/project/project-overview";
import {
  runPurchaser,
  purchaser,
} from "../../apps/desktop/src/main/modules/analysis/purchaser";
import { runDelivery } from "../../apps/desktop/src/main/delivery";
import {
  runTechnicalScores,
  technicalScores,
} from "../../apps/desktop/src/main/modules/outline/technical-scores";
import { runResponseRequirements } from "../../apps/desktop/src/main/response-requirements";
import { saveOutlineDraft } from "../../apps/desktop/src/main/modules/outline/outline-draft";
import {
  readOutlineScoreMappings,
  saveOutlineScoreMapping,
} from "../../apps/desktop/src/main/modules/outline/outline-score-mapping";
import {
  confirmOutlineSelection,
  readOutlineSelection,
} from "../../apps/desktop/src/main/modules/outline/outline-confirmation";
import {
  readServicePeriod,
  confirmServicePeriod,
} from "../../apps/desktop/src/main/modules/facts/project-facts";
import { adoptModelSectionCandidate } from "../../apps/desktop/src/main/modules/writing/section-draft";
import { SectionModelRunner } from "../../apps/desktop/src/main/modules/writing/section-model-runner";
import { readSectionModelMaterial } from "../../apps/desktop/src/main/modules/writing/section-model-material";
import {
  readSectionWritingPlan,
  saveSectionWritingPlan,
} from "../../apps/desktop/src/main/modules/writing/section-plan";
import { testModelSettings, reply } from "./support/writing-project";
import { configureLibraryPath } from "../../apps/desktop/src/main/modules/library/library-location";
import { saveLibraryProfile } from "../../apps/desktop/src/main/modules/library/company-profile";
import { addLibraryAssets } from "../../apps/desktop/src/main/modules/library/assets";
import { extractTemplateFromTender } from "../../apps/desktop/src/main/modules/template/template-extract";
import { confirmTemplate } from "../../apps/desktop/src/main/modules/template/template-field-edit";
import {
  readBusinessFill,
  setBusinessFieldValue,
  setBusinessFieldNa,
  resolveBusinessAuthorities,
} from "../../apps/desktop/src/main/modules/business/business-fill";
import { buildBusinessFilledDraft } from "../../apps/desktop/src/main/modules/business/business-fill-docx";
import {
  savePricingItem,
  confirmPricing,
} from "../../apps/desktop/src/main/modules/business/business-pricing";
import { buildRuleTables } from "../../apps/desktop/src/main/modules/business/business-rule-tables";
import { withProject } from "../../apps/desktop/src/main/infra/db/project-transaction";
import { previewDraftExport } from "../../apps/desktop/src/main/modules/export/draft-export";
import {
  publishDraftExport,
  readDraftExportPage,
  verifiedDraftExportPath,
} from "../../apps/desktop/src/main/modules/export/draft-export-file";
import { extractTemplateBlocks } from "../../apps/desktop/src/main/infra/content/docx-blocks";
import {
  chapterDraftFromCandidate,
  finalExportBlockers,
  SINGLE_SCOPE_ID,
} from "@chengtou/contracts";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  readFileSync,
  readdirSync,
  mkdirSync,
  mkdtempSync,
  copyFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { test, expect } from "vitest";
import JSZip from "jszip";

const sample = resolve(
  "测试项目/10.10【定稿】福州海关缉私局海水上新型洞察感知技术服务项目招标文件-金丰.docx",
);
const materials = resolve("测试项目/测试资料");
function rows(file: string) {
  return readFileSync(join(materials, file + ".md"), "utf8")
    .split(/\r?\n/)
    .filter((line) => line.startsWith("|"))
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim().replace(/（虚构）$/, "")),
    );
}
function company(library: string) {
  const profile = new Map(rows("公司资料").map(([k, v]) => [k, v]));
  const [contactPerson, phone] = profile.get("联系人 / 电话")!.split(" / ");
  expect(
    saveLibraryProfile(library, {
      name: profile.get("公司名称"),
      legalRepresentative: profile.get("法定代表人"),
      address: profile.get("注册地址"),
      creditCode: profile.get("统一社会信用代码"),
      contactPerson,
      phone,
      email: profile.get("电子邮箱"),
      bank: profile.get("开户银行"),
      bankAccount: profile.get("银行账号"),
    }).status,
  ).toBe("saved");
  const dir = join(materials, "空白占位图");
  const files = readdirSync(dir).filter((name) => name.endsWith(".png"));
  for (const name of files) {
    const kind = name.startsWith("业绩-")
      ? "业绩证明"
      : name.includes("身份证")
        ? "人员照片"
        : name.includes("体系认证")
          ? "体系认证"
          : name.includes("-证书") || name.includes("职称")
            ? "人员证书"
            : "资质证书";
    expect(
      addLibraryAssets(library, { kind, tags: [], paths: [join(dir, name)] })
        .status,
      name,
    ).toBe("imported");
  }
  return files.length;
}
async function analyze(folder: string) {
  const { sourceId } = await importSource(folder, sample);
  await convertSource(folder, sourceId);
  const scope = projectScopes(folder);
  expect(scope.single).toBe(true);
  confirmScope(folder, scope.revision, SINGLE_SCOPE_ID);
  const scopeVersion = confirmRange(folder, previewRange(folder).token);
  for (const run of [
    runProjectInfo,
    runProjectOverview,
    runPurchaser,
    runDelivery,
    runTechnicalScores,
    runResponseRequirements,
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
  expect(new Set(purchaser(folder).result!.fields.map((f) => f.value))).toEqual(
    new Set(["中华人民共和国福州海关"]),
  );
  const { confirmedAt, analysisRevision, result } = technicalScores(folder);
  const scores = result!.items;
  expect(scores).toHaveLength(9);
  expect(scores.reduce((n, s) => n + s.points, 0)).toBe(72);
  const chapters = scores.map((s) => ({
    id: "manual:" + randomUUID(),
    title: s.name.includes("响应情况") ? "技术和服务要求响应表" : s.name,
    attribute: "general" as const,
    contentMode: "ai" as const,
  }));
  saveOutlineDraft(folder, {
    scopeVersion,
    analysisConfirmedAt: confirmedAt!,
    analysisRevision: analysisRevision!,
    expectedVersion: 0,
    chapters: [
      chapterDraftFromCandidate({
        id: "manual:" + randomUUID(),
        title: "四、招标文件规定的加分证明材料（若有）",
      }),
      chapterDraftFromCandidate({
        id: "manual:" + randomUUID(),
        title: "一、开标一览表",
      }),
      ...chapters,
    ],
  });
  const { basisKey } = readOutlineScoreMappings(folder)!;
  scores.forEach((s, i) =>
    saveOutlineScoreMapping(folder, {
      basisKey,
      scoreId: s.id,
      decision: { kind: "chapter", chapterId: chapters[i].id },
    }),
  );
  confirmOutlineSelection(
    folder,
    readOutlineSelection(folder).review!.reviewKey,
  );
  const period = readServicePeriod(folder).review;
  const selected =
    period.status === "ambiguous"
      ? period.candidates.find((c) => c.value.includes("经采购人验收"))
      : period.status === "ready"
        ? { ...period.fact, reviewKey: period.reviewKey }
        : null;
  if (!selected) throw Error(period.status);
  confirmServicePeriod(folder, selected.reviewKey);
  const notes = rows("公司资料补充-模拟服务记录").find(
    ([key]) => key === "日常保养台账",
  )![1];
  const { config, settingsRevision } = testModelSettings(folder);
  for (const chapter of chapters) {
    const { review } = readSectionWritingPlan(folder, chapter.id);
    if (review.status !== "ready") throw Error(review.status);
    saveSectionWritingPlan(folder, chapter.id, {
      basisKey: review.basisKey,
      expectedPlanId: null,
      plan: review.suggestion,
    });
    const material = readSectionModelMaterial(folder, chapter.id);
    if (material.status !== "ready") throw Error(material.status);
    const response = chapter.title.includes("响应表");
    if (response)
      expect(
        material.data.excerpts.filter(
          (e) => e.kind === "technical_requirement",
        ),
      ).toHaveLength(46);
    const body = chapter.title.includes("维护服务")
      ? notes
      : chapter.title.includes("实施方案")
        ? selected.value
        : "请按本项评分标准补充方案与证明。";
    // 仅替代网络调用，不替投标人承诺满足任何评审项。
    const runner = new SectionModelRunner(config, async () =>
      response
        ? { ok: true, content: JSON.stringify({ matches: [] }), elapsedMs: 1 }
        : reply("【待核实】流程演示 · " + chapter.title + "\n\n" + body),
    );
    const runId = randomUUID();
    const result = await runner.generate(folder, chapter.id, {
      runId,
      settingsRevision,
      reviewKey: material.reviewKey,
    });
    expect(result).toMatchObject({ status: "stored" });
    adoptModelSectionCandidate(folder, chapter.id, {
      candidateId: runId,
      expectedBodyId: null,
    });
  }
}
test.skipIf(
  !existsSync(sample) ||
    !existsSync(materials) ||
    process.env.BID_SKIP_SAMPLE === "1",
)(
  "福州原件与虚拟公司资料从导入到合册草稿",
  async () => {
    const out = resolve("test-results/fuzhou");
    mkdirSync(out, { recursive: true });
    const root = mkdtempSync(join(out, "run-"));
    const library = join(root, "library.db");
    configureLibraryPath(library);
    try {
      const assets = company(library);
      const store = new ProjectStore(root);
      const { id } = store.create("福州流程演示", undefined, "full");
      const folder = store.projectFolder(id);
      const team = rows("公司资料").filter(([role]) =>
        ["项目经理", "技术负责人", "施工人员", "售后人员"].includes(role),
      );
      expect(team).toHaveLength(8);
      const evidence = rows("公司资料").flatMap(([a, b, c, d, e, f]) => {
        if (
          [
            "授权代表",
            "公司名称",
            "划型结论",
            "从业人员",
            "营业收入",
            "资产总额",
            "采购标的所属行业",
          ].includes(a)
        )
          return [{ groupId: "company", label: a, value: b }];
        if (b === "工程作业车" && c === "本公司")
          return [
            {
              groupId: "cars",
              label: b + " · " + a,
              value: "本公司自有" + b + "，" + a,
            },
          ];
        if (/^[123]$/u.test(a))
          return [
            {
              groupId: "projects",
              label: b,
              value: [c, d, e, f.split("；")[1].split("（")[0]].join("，"),
            },
          ];
        if (["发明专利", "软件著作权", "专利证书", "检测报告"].includes(a))
          return [{ groupId: "proofs", label: a + " · " + b, value: b }];
        return [];
      });
      expect(
        saveFactSheet(folder, {
          expectedVersion: 0,
          groups: [
            { id: "cars", title: "保障车辆" },
            { id: "team", title: "项目服务团队" },
            { id: "company", title: "企业" },
            { id: "projects", title: "业绩" },
            { id: "proofs", title: "证明材料" },
          ],
          items: [
            ...team.map(([role, name, gender, major, years, certs], i) => ({
              id: "staff" + i,
              groupId: "team",
              label: role + " · " + name,
              value: [
                name,
                gender,
                major,
                years,
                certs.replace(/（[BC]\d.+$/u, ""),
              ].join("，"),
              sourceKind: "user" as const,
              valueStrategy: "inherit" as const,
              sourceRef: { note: "虚拟公司资料" },
            })),
            ...evidence.map((e, i) => ({
              ...e,
              id: "proof" + i,
              sourceKind: "user" as const,
              valueStrategy: "inherit" as const,
              sourceRef: { note: "虚拟公司资料" },
            })),
          ],
        }).status,
      ).toBe("saved");
      expect(confirmFactSheet(folder, { expectedVersion: 1 }).status).toBe(
        "confirmed",
      );
      await analyze(folder);
      const template = await extractTemplateFromTender(folder, {
        automatic: true,
      });
      expect(template.status).toBe("imported");
      confirmTemplate(folder);
      withProject(folder, (db) => resolveBusinessAuthorities(folder, db));
      const prices = rows("投标报价信息").filter(([, price]) =>
        /^[\d,]+$/.test(price),
      );
      expect(prices).toHaveLength(3);
      for (const [name, price] of prices.slice().reverse())
        savePricingItem(folder, {
          name,
          spec: "",
          unit: "项",
          quantity: "1",
          unitPrice: price.replaceAll(",", ""),
        });
      const pricing = confirmPricing(folder);
      expect(pricing.summary).toMatchObject({
        totalFen: 96800000,
        totalCn: "玖拾陆万捌仟元整",
      });
      const initial = readBusinessFill(folder);
      const answer = initial.values.find((f) =>
        f.name.startsWith("实质性响应2 "),
      )!;
      expect(answer.value).toContain("采购人指定地点");
      expect(
        initial.values.filter((f) => f.name.startsWith("实质性响应")),
      ).toHaveLength(29);
      expect(
        initial.values
          .filter((f) => f.name === "所投采购包")
          .map((f) => f.value),
      ).toEqual(["1", "1", "1"]);
      expect(
        initial.values.find((f) => f.name === "分项报价合计（元）")?.value,
      ).toBe("968000.00");
      const override = "我方将在采购人指定地点提供服务。";
      setBusinessFieldValue(folder, answer.fieldId, override);
      withProject(folder, (db) => resolveBusinessAuthorities(folder, db));
      const tables = buildRuleTables(folder);
      const fill = readBusinessFill(folder);
      const salutations = fill.values.filter((f) => f.name === "致");
      expect(salutations).toHaveLength(11);
      expect(
        fill.chapters
          .filter((c) => c.na && c.na === c.total)
          .map((c) => c.title),
      ).toEqual([
        "二-10联合体协议（若有）",
        "二-11分包意向协议（若有）",
        "三-1优先类节能产品、环境标志产品价格扣除证明材料（若有）",
      ]);
      for (const field of salutations.filter((f) => f.status !== "na"))
        expect(field).toMatchObject({
          value: "中华人民共和国福州海关",
          source: "tender",
        });
      const draft = await buildBusinessFilledDraft(folder);
      copyFileSync(join(folder, draft.path), join(root, "business.docx"));
      const review = previewDraftExport(folder);
      if (review.status !== "ready") throw Error(review.status);
      expect(review.snapshot.chapters).toHaveLength(9);
      const report = {
        assets,
        pricing: pricing.summary,
        tables: tables.tables.map((t) => [t.result.key, t.result.rows.length]),
        stats: fill.stats,
        filled: draft.filled,
        skipped: draft.skipped.length,
        blockers: finalExportBlockers(review),
      };
      expect(
        report.blockers.some(
          (b) => b.includes("★评审项1") && b.includes("专项承诺函"),
        ),
      ).toBe(true);
      expect(
        fill.values
          .filter((v) => v.name === "姓名" && v.source === "fact")
          .map((v) => v.value),
      ).toEqual(team.slice(0, 4).map((t) => t[1]));
      const extra = review.snapshot.business!.fields.filter((f) =>
        String(f.id).startsWith("proof-"),
      );
      expect(draft.filled).toBe(
        fill.stats.filled + 4 * 6 + 8 + extra.length + 2,
      );
      expect(
        extra.filter((f) => String(f.name).startsWith("同类业绩")),
      ).toHaveLength(3);
      expect(review.snapshot.business?.images).toHaveLength(87);
      expect(
        review.snapshot.business?.fields.some(
          (f) => f.covered_by_response === 1,
        ),
      ).toBe(true);
      expect(
        report.blockers.filter((s) => s.includes("商务条件响应表仍有 29 项")),
      ).toHaveLength(1);
      await expect(
        publishDraftExport(folder, review.reviewKey, { mode: "final" }),
      ).rejects.toThrow(/待核实/);
      writeFileSync(
        join(root, "report.json"),
        JSON.stringify(
          { ...report, fields: fill.values, warnings: review.warnings },
          null,
          2,
        ),
      );
      await publishDraftExport(folder, review.reviewKey);
      const page = await readDraftExportPage(folder);
      expect(page.history[0].fileStatus).toBe("verified");
      const book = await verifiedDraftExportPath(folder, page.latest!.id);
      copyFileSync(book, join(root, "full.docx"));
      for (const path of [join(root, "business.docx"), book]) {
        const blocks = await extractTemplateBlocks(readFileSync(path));
        expect(
          blocks.filter((b) => b.text.startsWith("机动车登记证书-")),
        ).toHaveLength(3);
        expect(
          blocks.filter((b) => b.text.startsWith("本节不适用（")),
        ).toHaveLength(3);
        expect(
          blocks.filter((b) =>
            b.text.includes("公告网址：https://example.com/"),
          ),
        ).toHaveLength(3);
        for (const f of evidence.filter((e) => e.groupId === "projects")) {
          const start = blocks.findIndex((b) =>
            b.text.endsWith(" · " + f.label),
          );
          expect(start).toBeGreaterThan(0);
          expect(blocks[start + 1].text).toContain(f.value.split("，")[1]);
          expect(blocks.slice(start + 2, start + 9).map((b) => b.text)).toEqual(
            [
              "合同",
              "验收证明",
              "满意度评价",
              "中标公告",
              "中标通知书",
              "回款发票",
              "银行转账回单",
            ].map((k) => "业绩-" + f.label.replace(/项目$/u, "") + "-" + k),
          );
        }
        expect(
          blocks.filter((b) =>
            b.text.includes(
              "参加中华人民共和国福州海关的福州海关缉私局海水上新型洞察感知技术服务项目采购活动",
            ),
          ),
        ).toHaveLength(2);
        const forms = blocks.filter((b) =>
          b.text.includes("承建（承接）企业为福建海丝数智科技有限公司"),
        );
        expect(forms).toHaveLength(2);
        for (const f of forms) {
          expect(f.text.replace(/\s/gu, "")).toContain(
            "从业人员【待复核：2024年从业人员】人，营业收入为3860万元，资产总额为5120万元",
          );
          expect(f.text).toContain("属于小型企业");
        }
        const roster = blocks.find((b) =>
          b.rows?.[0]?.includes("拟在本项目中分担的任务"),
        );
        expect(roster?.rows?.slice(1).map((r) => [r[0], r[1], r[6]])).toEqual(
          team.map(([role, name], i) => [String(i + 1), name, role]),
        );
        const responses = blocks.filter(
          (b) =>
            b.rows?.[0]?.includes("投标响应") &&
            b.rows[0].includes("技术和服务要求"),
        );
        expect(responses).toHaveLength(1);
        if (path === book) expect(responses[0].rows).toHaveLength(47);
        const conditions = blocks.find((b) =>
          b.rows?.[0]?.includes("商务条件"),
        )?.rows;
        expect(conditions).toHaveLength(30);
        expect(conditions?.[2]?.[3]).toBe(override);
        expect(
          conditions
            ?.slice(1)
            .every(
              (r) =>
                r[0] === "1" &&
                r[1] === "1-1【待复核】" &&
                !!r[3] &&
                r[4].includes("【待复核"),
            ),
        ).toBe(true);
        expect(conditions?.[4]?.[2]).toContain("中标人提交单据");
        expect(
          blocks.filter((b) => b.text === "设备、平台及网络运维专项承诺函"),
        ).toHaveLength(1);
        expect(
          blocks.some((b) =>
            b.text.includes(
              "我方承诺，中标后在服务期内承担本项目设备、平台和网络的全部运维工作",
            ),
          ),
        ).toBe(true);
        const details = blocks.find((b) =>
          b.rows?.[0]?.includes("技术服务项目"),
        )?.rows;
        expect(details?.slice(1).map((r) => r.at(-1))).toEqual([
          "418000.00",
          "352000.00",
          "198000.00",
          "968000.00",
        ]);
        if (path === book)
          expect(
            responses[0].rows
              ?.slice(1)
              .every((r) => r[0] === "1" && r[1] === "1-1【待复核】"),
          ).toBe(true);
        const price = blocks.find((block) =>
          block.rows?.[0]?.includes("投标总价"),
        );
        expect(price?.rows?.[1]?.[4]).toBe("9800.00");
        expect(price?.rows?.[1]?.[2]?.replace(/\s/g, "")).toBe(
          "（大写金额）：玖拾陆万捌仟元整（小写金额）：968000.00",
        );
      }
      const doc = await JSZip.loadAsync(readFileSync(book));
      const xml = await doc.file("word/document.xml")!.async("string");
      const captions = [
        ...xml.matchAll(/<w:t[^>]*>([^<]+（[^<]+?） · [^<]+)<\/w:t>/gu),
      ].map((m) => m[1]);
      expect(captions).toHaveLength(45);
      const teamStart = xml.indexOf("拟在本项目中分担的任务");
      const signOff = xml.indexOf("投标人名称", teamStart);
      expect(signOff).toBeGreaterThan(teamStart);
      expect(xml.indexOf(captions[0])).toBeGreaterThan(signOff);
      expect(captions.filter((c) => c.endsWith("身份证人像面"))).toEqual(
        team.map(([role, name]) => name + "（" + role + "） · 身份证人像面"),
      );
      for (const token of [
        "福建海丝数智科技有限公司",
        "FJJF20250072",
        "SIM-04",
        "保障车辆",
      ])
        expect(xml.includes(token), token).toBe(true);
      expect(report.blockers.filter((t) => t.startsWith("重点核对"))).toEqual(
        [],
      );
      const letter = fill.values.find((f) =>
        f.fieldId.startsWith("biz-letter-"),
      )!;
      setBusinessFieldNa(folder, letter.fieldId, "不需要");
      const priceField = fill.values.find(
        (f) => f.name === "投标总价（小写）",
      )!;
      setBusinessFieldValue(folder, priceField.fieldId, "960000.00");
      const conflict = previewDraftExport(folder);
      const alerts = finalExportBlockers(conflict);
      expect(
        alerts.some((t) => t.includes("缺少完整") && t.includes("专项承诺")),
      ).toBe(true);
      expect(alerts.some((t) => t.includes("与确认总价不一致"))).toBe(true);
      savePricingItem(folder, {
        name: "新增分项",
        spec: "",
        unit: "项",
        quantity: "1",
        unitPrice: "100",
      });
      const exempt = fill.values.find((f) =>
        f.naReason?.includes("不允许合同分包"),
      )!;
      setBusinessFieldNa(folder, exempt.fieldId, null);
      withProject(folder, (db) => resolveBusinessAuthorities(folder, db));
      expect(
        readBusinessFill(folder).values.some(
          (f) => f.chapterId === exempt.chapterId && f.status === "na",
        ),
      ).toBe(false);
      const reset = readBusinessFill(folder).values.filter((f) =>
        ["单价（元）", "分项报价合计（元）"].includes(f.name),
      );
      expect(reset).toHaveLength(4);
      expect(reset.every((f) => !f.value)).toBe(true);
    } finally {
      configureLibraryPath(null);
      if (!process.env.BID_KEEP_FUZHOU)
        rmSync(root, { recursive: true, force: true });
    }
  },
  60000,
);
