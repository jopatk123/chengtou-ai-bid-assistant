import { expect, test } from "vitest";
import { DatabaseSync } from "node:sqlite";
import {
  applicabilityEvidence,
  type BusinessDraftSnapshot,
  type DraftExportWarning,
} from "@chengtou/contracts";
import { businessWarnings } from "../../apps/desktop/src/main/modules/business/full-book-snapshot";
import {
  attachmentFileKey,
  authorityMaterial,
  matchKey,
  matchLockedConstructionFields,
  purchaserSalutation,
  readFactAuthorities,
  readLibraryAuthorities,
  similarProjectsSummary,
} from "../../apps/desktop/src/main/modules/business/business-authorities";
import { totalField } from "../../apps/desktop/src/main/modules/business/pricing-fields";
import { constructionSummaryCells } from "../../apps/desktop/src/main/modules/business/item-prices";

function warningText(warning: DraftExportWarning) {
  return "message" in warning ? warning.message : "";
}

test("施工招标不接受联合体不依赖采购包", () => {
  const evidence = applicabilityEvidence([
    {
      name: "招标文件",
      role: "tender",
      blocks: [{ text: "本项目不接受联合体投标。" }],
    },
  ]);
  expect(evidence.consortium?.quote).toBe("本项目不接受联合体投标。");
});

test("施工标定稿预检不把品目号和商务条件表当阻断", () => {
  const business = {
    version: 1,
    blankSha256: "a",
    chapters: [{ id: "c1", startBlock: 0, endBlock: 1 }],
    fields: [
      {
        id: "f1",
        form_lot: "1",
        form_item: "【待复核】",
        name: "品目号",
        status: "filled",
      },
      {
        id: "biz-answer-0",
        form_index: 0,
        name: "商务答复",
        status: "pending",
        context: "采购包 | 品目号 | 商务条件 | 投标响应 | 是否偏离及说明 · ",
      },
    ],
    staleIds: [],
  } as BusinessDraftSnapshot;
  const service = businessWarnings(business, "service").map(warningText);
  expect(service.some((message) => message.includes("品目号"))).toBe(true);
  expect(service.some((message) => message.includes("商务条件响应表"))).toBe(
    true,
  );
  const construction = businessWarnings(business, "construction").map(
    warningText,
  );
  expect(construction.some((message) => message.includes("品目号"))).toBe(
    false,
  );
  expect(
    construction.some((message) => message.includes("商务条件响应表")),
  ).toBe(false);
});

test("施工标定稿把未附保证金凭证和未盖签章列为待处理", () => {
  const business = {
    version: 1,
    blankSha256: "a",
    chapters: [
      { id: "c1", title: "五、投标保证金", startBlock: 0, endBlock: 1 },
    ],
    fields: [
      {
        id: "bond",
        chapter_id: "c1",
        name: "投标保证金凭证",
        kind: "attachment",
        status: "pending",
        signature: 0,
        required: 0,
      },
      {
        id: "sign",
        chapter_id: "c1",
        name: "投标人（盖单位公章）",
        kind: "text",
        status: "pending",
        signature: 1,
        required: 0,
      },
    ],
    staleIds: [],
  } as BusinessDraftSnapshot;
  const messages = businessWarnings(business, "construction").map(warningText);
  expect(messages.some((message) => message.includes("缺少附件"))).toBe(true);
  expect(messages.some((message) => message.includes("签章"))).toBe(true);
});

test("日期空位与已确认投标日期对位", () => {
  expect(matchKey("日期")).toBe(matchKey("投标日期"));
});

test("施工投标函致和总报价空位可识别", () => {
  expect(purchaserSalutation("致", "致：＿＿＿＿＿＿")).toBe(true);
  expect(purchaserSalutation("致", "致：（招标人名称）")).toBe(true);
  expect(
    totalField({
      name: "投标总报价（大写）",
      kind: "text",
      signature: 0,
      context: "投标总报价（大写）：＿＿＿＿＿＿",
    }),
  ).toBe("cn");
  expect(
    totalField({
      name: "投标总价（小写）",
      kind: "text",
      signature: 0,
      context: "投标总价（小写）：＿＿＿＿＿＿",
    }),
  ).toBe("amount");
});

test("施工汇总表按分部分项名称回填金额", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE pricing_item (name TEXT, spec TEXT, amount_fen INTEGER);",
  );
  db.exec(
    `INSERT INTO pricing_item (name, amount_fen) VALUES
      ('分部分项工程费', 17649226000),
      ('措施项目费', 839440000),
      ('其他项目费', 356762000),
      ('规费', 524650000),
      ('税金', 1615922000);`,
  );
  const cells = constructionSummaryCells(db, 20986000000);
  expect(cells.map((cell) => [cell.name, cell.value])).toEqual([
    ["分部分项工程", "176492260.00"],
    ["措施项目", "8394400.00"],
    ["其他项目", "3567620.00"],
    ["规费", "5246500.00"],
    ["税金", "16159220.00"],
    ["合计", "209860000.00"],
  ]);
});

test("施工招标原文抽出项目编号、保证金和缺陷责任期，不把 15.2 读成 224 个月", () => {
  const locked = matchLockedConstructionFields([
    "招标项目编号：晋建施招20260922030",
    "6.2.投标保证金提交的金额：50万元人民币（下同）。",
    "缺陷责任期的具体期限：24个月。",
    "1缺陷责任期15.224个月",
    "2.7.质量要求：符合工程施工质量验收规范并达到合格标准，装配式建筑",
    "须按相关规定并通过建设行政主管部门的装配式",
    "建筑认定。",
  ]);
  expect(locked).toEqual({
    bidNo: "晋建施招20260922030",
    defect: "24个月",
    bond: "50万元",
    quality:
      "符合工程施工质量验收规范并达到合格标准，装配式建筑须按相关规定并通过建设行政主管部门的装配式建筑认定",
  });
});

test("招标编号按通用模式抽取，不限闽南字头", () => {
  expect(
    matchLockedConstructionFields(["招标编号：粤建招20240012"]).bidNo,
  ).toBe("粤建招20240012");
  expect(
    matchLockedConstructionFields(["招标项目编号：GC-2024-001"]).bidNo,
  ).toBe("GC-2024-001");
});

test("项目经理注册号按省份字头抽取，不限闽", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    `CREATE TABLE fact_item (
      id TEXT, label TEXT, value_text TEXT, source_kind TEXT,
      status TEXT, value_strategy TEXT, verified_version INTEGER, version INTEGER
    );`,
  );
  db.exec(
    `INSERT INTO fact_item (id,label,value_text,source_kind,status,value_strategy,verified_version,version)
     VALUES ('1','证书','一级建造师（建筑工程）注册编号：粤13500000001','user','confirmed','inherit',1,1);`,
  );
  expect(
    readFactAuthorities(db).find((entry) => entry.label === "注册编号")?.value,
  ).toBe("粤13500000001");
});

test("资信库业绩汇总成类似项目情况", () => {
  expect(
    similarProjectsSummary([
      {
        id: "p1",
        projectName: "晋江虚构湾商办综合体项目（虚构工程）",
        clientName: "福建虚构湾置业发展有限公司（虚构单位）",
        amountWan: 23600,
        completedAt: "2024-11",
        role: "施工总承包",
        proofAssetIds: [],
        description: null,
        updatedAt: "t",
      },
    ]),
  ).toBe(
    "晋江虚构湾商办综合体项目，福建虚构湾置业发展有限公司，23600万元，2024-11",
  );
});

test("营业执照复印件按文件名对上营业执照图片", () => {
  expect(attachmentFileKey("营业执照（复印件）")).toBe("营业执照");
  expect(attachmentFileKey("营业执照.png")).toBe("营业执照");
  expect(
    attachmentFileKey("营业执照.png").includes(
      attachmentFileKey("营业执照（复印件）"),
    ),
  ).toBe(true);
});

test("投标保证金转账回单按文件名对上保证金凭证槽", () => {
  expect(attachmentFileKey("投标保证金凭证（复印件）")).toBe("投标保证金凭证");
  expect(attachmentFileKey("投标保证金转账回单.png")).toBe("投标保证金凭证");
  expect(attachmentFileKey("投标保证金保函.jpg")).toBe("投标保证金凭证");
});

test("身份证人像面和财务审计报告按文件名对上资信库图片", () => {
  expect(
    attachmentFileKey("法定代表人身份证人像面.png").includes(
      attachmentFileKey("法定代表人身份证人像面（复印件）"),
    ),
  ).toBe(true);
  expect(
    attachmentFileKey("2024年度财务审计报告.png").includes(
      attachmentFileKey("财务审计报告（复印件）"),
    ),
  ).toBe(true);
  expect(
    attachmentFileKey("法定代表人授权委托书.png").includes(
      attachmentFileKey("法定代表人授权委托书（复印件）"),
    ),
  ).toBe(true);
});

test("资信库 extra_json 回填单位性质、性别、职务和投标日期", () => {
  const entries = readLibraryAuthorities({
    company_name: "闽南宏屹建设集团有限公司",
    extra_json: JSON.stringify({
      单位性质: "有限责任公司",
      法定代表人性别: "男",
      法定代表人职务: "董事长",
      投标日期: "2026年3月1日",
      授权代表: "林晓芳（虚构人物）",
    }),
  });
  expect(entries.find((entry) => entry.label === "单位性质")?.value).toBe(
    "有限责任公司",
  );
  expect(entries.find((entry) => entry.label === "性别")?.value).toBe("男");
  expect(entries.find((entry) => entry.label === "职务")?.value).toBe("董事长");
  expect(entries.find((entry) => entry.label === "投标日期")?.value).toBe(
    "2026年3月1日",
  );
  expect(entries.find((entry) => entry.label === "授权代表")?.value).toBe(
    "林晓芳",
  );
});

test("资信 extra_json 不把 title/date 写进职务和投标日期，联系人不复用为授权代表", () => {
  const entries = readLibraryAuthorities({
    company_name: "闽南宏屹建设集团有限公司",
    contact_person: "林晓芳（虚构人物）",
    extra_json: JSON.stringify({
      title: "关于某某的函",
      date: "2012-01-01",
      gender: "女",
    }),
  });
  expect(entries.find((entry) => entry.label === "联系人")?.value).toBe(
    "林晓芳",
  );
  expect(entries.find((entry) => entry.label === "授权代表")).toBeUndefined();
  expect(entries.find((entry) => entry.label === "职务")).toBeUndefined();
  expect(entries.find((entry) => entry.label === "性别")).toBeUndefined();
  expect(entries.find((entry) => entry.label === "投标日期")).toBeUndefined();
});

test("资信库身份去掉虚构人物标注", () => {
  const entries = readLibraryAuthorities({
    company_name: "闽南宏屹建设集团有限公司",
    legal_representative: "陈志远（虚构人物）",
    contact_person: "林晓芳（虚构人物）",
  });
  expect(entries.find((entry) => entry.label === "法定代表人")?.value).toBe(
    "陈志远",
  );
  expect(entries.find((entry) => entry.label === "联系人")?.value).toBe(
    "林晓芳",
  );
  expect(entries.find((entry) => entry.label === "授权代表")).toBeUndefined();
});

test("类似项目情况只本地回填，不进模型材料", () => {
  const client = "杭州市滨江区城市建设发展有限公司";
  expect(
    authorityMaterial([
      {
        label: "类似项目情况",
        value: `滨江工程，${client}，1860万元`,
        source: "credential",
        localOnly: true,
      },
    ]).some((entry) => entry.value.includes(client)),
  ).toBe(false);
});

test("跨行质量要求不得跨越范围断点或吞下下一条", () => {
  const first = "质量要求：符合工程施工质量验收规范并达到合格标准，装配式建筑";
  for (const rest of [[], ["", "建筑认定。"], ["2.8. 其他要求。"]])
    expect(
      matchLockedConstructionFields([first, ...rest]).quality,
    ).toBeUndefined();
  expect(
    matchLockedConstructionFields(["质量要求：合格", "质量要求：优良"]).quality,
  ).toBeUndefined();
});
test("项目负责人字段能读取项目经理姓名，但不混入编号", () => {
  expect(matchKey("项目负责人")).toBe(matchKey("项目经理姓名"));
  expect(matchKey("项目负责人")).toBe(matchKey("项目负责人姓名"));
  expect(matchKey("项目负责人")).not.toBe(matchKey("项目经理注册编号"));
});
