/**
 * 一次性演示脚本：按福建省 2022 第八章生成已填五里合册。
 * 产品路径是桌面应用抽章/重建底稿 + 商务回填 + 合册，不要把本脚本当成产品能力。
 *
 *   node --max-old-space-size=8192 scripts/wuli-chapter8-volume.mjs
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import JSZip from "jszip";
import { readImageInfo } from "../apps/desktop/src/main/infra/files/image-info";
import { volumeInspection } from "./wuli-chapter8-inspect";
import {
  wordNamespaces,
  wordParagraph,
  wordRun,
} from "../apps/desktop/src/main/modules/export/draft-word-ml";

const GATEWAY = "https://token.ctxjj.com:8443/v1";
const TEXT_MODEL = "glm-5.4";
const IMAGE_MODEL = "doubao-seedream-5-0-flash-260915";
const TEXT_WIDTH = 9026;
const EMU_PER_PIXEL = 9525;
const EMU_PER_TWIP = 635;
const PAGE = { w: 11906, h: 16838, m: 1440 };
const xmlDecl = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const relationNs =
  "http://schemas.openxmlformats.org/package/2006/relationships";
const mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.";

const FACTS = {
  bidNo: "晋建施招20260922030",
  project: "五里高新园商办综合体项目",
  purchaser: "晋江永佳置业有限公司",
  site: "晋江经济开发区（五里园）",
  company: "闽南宏屹建设集团有限公司",
  creditCode: "91350582MA33XXXX0X",
  legal: "陈宏彬",
  address: "福建省泉州市虚构区湖滨虚构大道66号虚构大厦18层",
  manager: "黄启铭",
  managerReg: "闽1352108XXXX",
  managerB: "闽建安B（2024）000XXX",
  agent: "林志远",
  total: 209_860_000,
  totalUpper: "贰亿零玖佰捌拾陆万元整",
  duration: 768,
  quotaDuration: 960,
  quality: "合格",
  defectMonths: 24,
  bond: 500_000,
  bondUpper: "伍拾万元整",
  area: "58798.10",
  controlWan: "21011.0552",
  date: "2026年12月26日",
} as const;

const PART_ITEMS: {
  code: string;
  name: string;
  unit: string;
  qty: string;
  amount: number;
}[] = [
  {
    code: "010101",
    name: "土石方工程",
    unit: "m³",
    qty: "48500",
    amount: 8_280_000,
  },
  {
    code: "010501",
    name: "基坑支护工程",
    unit: "项",
    qty: "1",
    amount: 12_680_000,
  },
  {
    code: "010301",
    name: "桩基工程",
    unit: "m",
    qty: "12600",
    amount: 18_420_000,
  },
  {
    code: "010401",
    name: "地下室结构工程",
    unit: "m³",
    qty: "18500",
    amount: 22_150_000,
  },
  {
    code: "010402",
    name: "上部主体结构工程",
    unit: "m³",
    qty: "28600",
    amount: 41_200_000,
  },
  {
    code: "010601",
    name: "砌筑工程",
    unit: "m³",
    qty: "8200",
    amount: 6_150_000,
  },
  {
    code: "010701",
    name: "屋面及防水工程",
    unit: "m²",
    qty: "12800",
    amount: 3_840_000,
  },
  {
    code: "010801",
    name: "人防工程",
    unit: "m²",
    qty: "4200",
    amount: 5_460_000,
  },
  {
    code: "011001",
    name: "装饰装修工程",
    unit: "m²",
    qty: "52000",
    amount: 18_620_000,
  },
  {
    code: "011101",
    name: "建筑幕墙工程",
    unit: "m²",
    qty: "18600",
    amount: 9_780_000,
  },
  {
    code: "030101",
    name: "给排水及消防工程",
    unit: "项",
    qty: "1",
    amount: 7_420_000,
  },
  {
    code: "030201",
    name: "电气及供配电工程",
    unit: "项",
    qty: "1",
    amount: 6_860_000,
  },
  { code: "030301", name: "暖通工程", unit: "项", qty: "1", amount: 5_240_000 },
  {
    code: "030401",
    name: "电梯工程",
    unit: "台",
    qty: "12",
    amount: 3_680_000,
  },
  {
    code: "010901",
    name: "装配式混凝土预制构件安装",
    unit: "m³",
    qty: "3600",
    amount: 4_920_000,
  },
  {
    code: "040101",
    name: "室外景观及配套工程",
    unit: "项",
    qty: "1",
    amount: 1_792_260,
  },
];

const MEASURE_ITEMS: { name: string; amount: number }[] = [
  { name: "安全文明施工费", amount: 4_200_000 },
  { name: "夜间施工增加费", amount: 380_000 },
  { name: "二次搬运费", amount: 420_000 },
  { name: "大型机械设备进出场及安拆费", amount: 980_000 },
  { name: "脚手架工程", amount: 1_520_000 },
  { name: "混凝土模板及支架", amount: 894_400 },
];

const OTHER_ITEMS: { name: string; amount: number }[] = [
  { name: "暂列金额", amount: 2_100_000 },
  { name: "专业工程暂估价", amount: 1_467_620 },
];

const STAFF: {
  post: string;
  name: string;
  cert: string;
  years: string;
}[] = [
  {
    post: "项目经理",
    name: "黄启铭",
    cert: "一级建造师（建筑工程）闽1352108XXXX；B证闽建安B（2024）000XXX",
    years: "16",
  },
  {
    post: "技术负责人",
    name: "林志远",
    cert: "一级建造师（建筑工程）闽1352112XXXX；中级工程师",
    years: "18",
  },
  {
    post: "施工员",
    name: "吴建平",
    cert: "施工员岗位证书闽施2021XXXX",
    years: "11",
  },
  {
    post: "质量员",
    name: "郑晓燕",
    cert: "质量员岗位证书闽质2020XXXX",
    years: "9",
  },
  {
    post: "安全员",
    name: "何志强",
    cert: "C证闽建安C（2023）00XXXX",
    years: "10",
  },
  {
    post: "材料员",
    name: "蔡丽华",
    cert: "材料员岗位证书闽材2019XXXX",
    years: "8",
  },
  {
    post: "资料员",
    name: "王芳",
    cert: "资料员岗位证书闽资2022XXXX",
    years: "7",
  },
  {
    post: "机械员",
    name: "刘海波",
    cert: "机械员岗位证书闽机2020XXXX",
    years: "12",
  },
];

const WORKS = [
  [
    "虚构市滨湖科创商办综合体项目",
    "虚构市滨湖科创园区开发有限公司",
    "18800",
    "2023-11",
  ],
  [
    "虚构市高新园区研发办公用房建设项目",
    "虚构市高新技术产业投资集团有限公司",
    "15600",
    "2024-06",
  ],
  [
    "虚构县产业园区标准厂房及宿舍配套工程",
    "虚构县工业园区开发建设有限公司",
    "10200",
    "2025-03",
  ],
];

type OrgChapter = { title: string; paragraphs: string[] };
type ImagePart = {
  id: string;
  title: string;
  bytes: Buffer;
  width: number;
  height: number;
  relationshipId: string;
  drawingId: number;
  extension: "png" | "jpg";
  contentType: string;
};

function readGatewayKeys() {
  const text = readFileSync(
    resolve("docs/04-模型网关Key与调用说明.md"),
    "utf8",
  );
  const textKey = /文本 \| `(sk-[^`]+)`/u.exec(text)?.[1];
  const imageKey = /视频\/图像 \| `(sk-[^`]+)`/u.exec(text)?.[1];
  if (!textKey || !imageKey) throw new Error("文档中未找到文本或图像网关 Key");
  return { textKey, imageKey };
}

let TEXT_KEY = "";
let IMAGE_KEY = "";

function say(text = "") {
  process.stdout.write(text + "\n");
}

function money(n: number) {
  return n.toFixed(2);
}

function unitPrice(amount: number, qty: string) {
  const q = Number(qty);
  return q ? (amount / q).toFixed(2) : money(amount);
}

function p(
  text: string,
  style: "Normal" | "Heading1" | "Heading2" | "Title" = "Normal",
) {
  const align =
    style === "Title" || style === "Heading1" ? '<w:jc w:val="center"/>' : "";
  const styleId = style === "Title" ? "DraftTitle" : style;
  return wordParagraph(wordRun(text), styleId, false).replace(
    "</w:pPr>",
    `${align}</w:pPr>`,
  );
}

function pageBreak() {
  return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
}

function table(headers: string[], rows: string[][]) {
  const columns = headers.length;
  const width = Math.floor(TEXT_WIDTH / columns);
  const last = TEXT_WIDTH - width * (columns - 1);
  const widths = headers.map((_, i) => (i === columns - 1 ? last : width));
  const grid = widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("");
  const borders = ["top", "left", "bottom", "right", "insideH", "insideV"]
    .map((name) => `<w:${name} w:val="single" w:sz="4" w:color="666666"/>`)
    .join("");
  function rowXml(cells: string[], heading: boolean) {
    const tds = cells
      .map((cell, index) => {
        const color = heading ? '<w:shd w:fill="D9E2F3"/>' : "";
        return (
          `<w:tc><w:tcPr><w:tcW w:w="${widths[index]}" w:type="dxa"/>${color}</w:tcPr>` +
          wordParagraph(
            wordRun(cell, heading ? "<w:b/>" : ""),
            "Normal",
            false,
            "left",
          ) +
          "</w:tc>"
        );
      })
      .join("");
    return `<w:tr>${heading ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${tds}</w:tr>`;
  }
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${TEXT_WIDTH}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr>` +
    `<w:tblGrid>${grid}</w:tblGrid>${rowXml(headers, true)}${rows.map((r) => rowXml(r, false)).join("")}</w:tbl>`
  );
}

function imageXml(image: ImagePart) {
  const scale = Math.min(
    1,
    (TEXT_WIDTH * EMU_PER_TWIP) / (image.width * EMU_PER_PIXEL),
    (9000 * EMU_PER_TWIP) / (image.height * EMU_PER_PIXEL),
  );
  const cx = Math.round(image.width * EMU_PER_PIXEL * scale);
  const cy = Math.round(image.height * EMU_PER_PIXEL * scale);
  const { relationshipId, drawingId, title } = image;
  return (
    `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing>` +
    `<wp:inline distT="0" distB="0" distL="0" distR="0">` +
    `<wp:extent cx="${cx}" cy="${cy}"/>` +
    `<wp:docPr id="${drawingId}" name="${title}" descr="${title}"/>` +
    `<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
    `<a:graphic><a:graphicData uri="${wordNamespaces.pic}">` +
    `<pic:pic><pic:nvPicPr><pic:cNvPr id="${drawingId}" name="${title}" descr="${title}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${relationshipId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>` +
    p(`附图：${title}（虚构演示，不得用于真实投标）`)
  );
}

function fallbackOrg(): OrgChapter[] {
  const { project, site, duration, quotaDuration, manager, area } = FACTS;
  return [
    {
      title: "工程概况与编制依据",
      paragraphs: [
        `${project}位于${site}，招标人为晋江永佳置业有限公司，招标编号晋建施招20260922030。工程为酒店、办公、商业及其他配套综合体，总建筑面积${area}平方米，地下建筑面积16577.24平方米。1-1#楼地上15层、地下2层，建筑高度68.45米；1-2#楼地上19层、地下2层，建筑高度75.45米；1-3#、1-4#楼地上3层。建筑最高高度75.45米，基坑开挖最大深度9.25米，人防工程防护等级为甲类核六常六级。1-2#、1-3#、1-4#楼为装配式混凝土建筑。`,
        `投标总工期${duration}个日历天，定额工期${quotaDuration}个日历天。本施工组织设计由项目经理${manager}牵头编制，依据施工图纸、工程量清单、福建省及晋江市现行施工规范、绿色建筑和危大工程管理规定，以及投标总价209860000元对应的资源投入安排。`,
      ],
    },
    {
      title: "施工重点难点及对策",
      paragraphs: [
        `本工程重点在于：一是${duration}天工期较定额压缩192天，四栋同步穿插；二是基坑最大开挖9.25米，紧邻开发区道路与既有管线；三是1-2#楼75.45米高层与装配式构件吊装交叉；四是人防、幕墙、机电、景观多专业在有限场地内交叉。对策是编制总进度、月进度、周进度三级计划，以桩基—地下室—主体—装饰安装为关键线路，空间占满、工序搭接；中标后立即组织图纸会审、专项方案和专家论证。`,
        `针对场地狭小，采用分区封闭、材料分批进场、垂直运输与水平运输分时；针对雨季，基坑和地下室设置截水、降水和应急抽排。项目经理${manager}每周主持生产例会，滞后工序当日纠偏。`,
      ],
    },
    {
      title: "工程管理与安全文明施工对策",
      paragraphs: [
        `实行项目经理负责制，${manager}全面负责施工组织、资源调配和履约。建立技术、施工、质量、安全、材料、资料岗位界面，执行技术交底、样板引路和三检制，与建设单位晋江永佳置业有限公司、监理及设计保持周例会。`,
        `安全文明按晋江和泉州渣土运输、扬尘和封闭管理要求实施：出入口冲洗、道路硬化、材料覆盖、湿法作业；临时用电三级配电两级漏电保护；临边洞口定型化防护。创建无欠薪项目部，落实实名制和农民工工资专用账户。`,
      ],
    },
    {
      title: "危大工程：基坑及深基坑",
      paragraphs: [
        `基坑最大开挖深度9.25米，施工前编制专项方案并按规定论证。开挖分层分段对称，先支护后开挖；坑边堆载和机械作业距离按方案控制；沿坑边设排水沟、集水井、防护栏杆和监测点，监测位移、沉降和周边管线。降水与开挖同步，雨期备足抽排。`,
      ],
    },
    {
      title: "危大工程：模板及支撑体系",
      paragraphs: [
        `地下室和标准层模板支撑按专项方案搭设，高大模板按规定论证。立杆基础坚实，扫地杆、水平杆和剪刀撑齐全，验收合格后方可浇筑。混凝土浇筑控制顺序与速度，拆模办理申请并达到强度。`,
      ],
    },
    {
      title: "危大工程：起重吊装及起重机械",
      paragraphs: [
        `塔式起重机和施工升降机委托具备资格的单位安装拆卸，安装后验收登记。吊装执行十不吊，司机与信号工统一指挥。1-2#楼装配式构件使用专用吊具和计算吊点，作业区警戒。大风停止吊装。`,
      ],
    },
    {
      title: "危大工程：脚手架工程",
      paragraphs: [
        `外架随主体升高，连墙件按方案设置，作业层满铺脚手板并设栏杆挡脚板和密目网。使用中禁止超载和擅自拆除杆件，大风暴雨后全面检查。拆除由上而下。`,
      ],
    },
    {
      title: "危大工程：建筑幕墙安装",
      paragraphs: [
        `幕墙专项方案覆盖预埋件复核、构件吊装和密封胶施工。高处作业使用验收合格的吊篮或平台，独立安全绳；楼层临边防护齐全。大风停止幕墙吊装。`,
      ],
    },
    {
      title: "危大工程：钢结构网架索膜",
      paragraphs: [
        `如遇钢结构、网架或索膜，安装前编制专项方案，形成稳定体系前设临时支撑，索力分级同步张拉并监测变形。高空作业防坠落。`,
      ],
    },
    {
      title: "危大工程：人工挖孔桩",
      paragraphs: [
        `若采用人工挖孔桩，孔口护圈、有害气体检测、持续通风和安全电压照明必须落实，孔口不得离人。雨期遮盖防灌孔。不具备条件时改用机械成孔并办理变更。`,
      ],
    },
    {
      title: "危大工程：装配式混凝土预制构件安装",
      paragraphs: [
        `1-2#、1-3#、1-4#楼为装配式混凝土建筑。构件进场核验编号、外观和吊点，专用吊具缓起缓落，就位后临时固定，节点灌浆饱满度按方案检查。吊装下方禁止交叉通行。`,
      ],
    },
    {
      title: "绿色建筑等级要求",
      paragraphs: [
        `成立以${manager}为组长的绿色施工小组，将节能、节水、节材、节地和环境保护指标分解到土建、安装和景观。临建节能灯具，机械减少空载，现场循环用水，弃渣按晋江规定密闭运输。优先采用符合绿色建筑评价的保温、门窗和装修材料。`,
      ],
    },
    {
      title: "质量保证措施",
      paragraphs: [
        `质量目标为${FACTS.quality}，一次验收合格。测量放线、钢筋、模板、混凝土、防水、幕墙和机电为质量控制点。隐蔽工程先检后盖。材料进场核验合格证和复试。`,
      ],
    },
    {
      title: "工程进度计划",
      paragraphs: [
        `总工期${duration}日历天。准备期完成临建、桩机和塔吊；随后基坑与桩基、地下室、主体结构、砌筑与机电预埋、装饰幕墙、室外景观依次流水。四栋按1-3#/1-4#低区先出、1-1#与1-2#主体平行的原则组织。`,
      ],
    },
    {
      title: "资源配置与劳动力计划",
      paragraphs: [
        `劳动力按基础、主体、装饰安装三阶段配置，高峰期钢筋工、木工、混凝土工和架子工集中。垂直运输按1-1#、1-2#分别设置塔吊，低区楼使用汽车吊辅助装配式构件。材料按进度分批进场，减少二次搬运。`,
      ],
    },
  ];
}

function parseJsonObject(text: string): Record<string, unknown> | undefined {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/u.exec(text);
  const raw = (fenced?.[1] ?? text).trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return;
  try {
    const value: unknown = JSON.parse(raw.slice(start, end + 1));
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return;
  }
}

async function liveTextCall(task: string, prompt: string) {
  const started = Date.now();
  const response = await fetch(`${GATEWAY}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TEXT_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: TEXT_MODEL,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.4,
    }),
  });
  const body = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string };
  };
  const content = body.choices?.[0]?.message?.content?.trim() ?? "";
  say(
    `- ${task}：${GATEWAY} 模型 ${TEXT_MODEL} HTTP ${response.status} ${response.ok && content ? "成功" : "失败"}，${Date.now() - started}ms`,
  );
  if (body.error?.message) say(`  错误：${body.error.message}`);
  return {
    ok: response.ok && Boolean(content),
    content,
    httpStatus: response.status,
  };
}

async function liveImageCall(title: string, prompt: string, dest: string) {
  const started = Date.now();
  const response = await fetch(`${GATEWAY}/images/generations`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${IMAGE_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: IMAGE_MODEL,
      prompt,
      size: "1024x1024",
      n: 1,
      response_format: "b64_json",
    }),
  });
  const body = (await response.json()) as {
    data?: { b64_json?: string }[];
    error?: { message?: string };
  };
  const b64 = body.data?.[0]?.b64_json;
  say(
    `- 图像「${title}」：${GATEWAY} 模型 ${IMAGE_MODEL} HTTP ${response.status} ${b64 ? "成功" : "失败"}，${Date.now() - started}ms`,
  );
  if (body.error?.message) say(`  错误：${body.error.message}`);
  if (!b64) return;
  writeFileSync(dest, Buffer.from(b64, "base64"));
  return dest;
}

function mergeOrg(generated: OrgChapter[] | undefined): OrgChapter[] {
  const fallback = fallbackOrg();
  if (!generated?.length) return fallback;
  const byTitle = new Map(
    generated.map((item) => [item.title.replace(/\s+/g, ""), item]),
  );
  return fallback.map((item) => {
    const hit =
      byTitle.get(item.title.replace(/\s+/g, "")) ??
      generated.find((row) => row.title.includes(item.title.slice(0, 6)));
    const paragraphs = hit?.paragraphs.filter((row) => row.trim().length > 40);
    return paragraphs?.length ? { title: item.title, paragraphs } : item;
  });
}

function headerXml() {
  return (
    `${xmlDecl}<w:hdr xmlns:w="${wordNamespaces.w}">` +
    `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="1F4E79"/></w:pBdr><w:jc w:val="center"/></w:pPr>` +
    wordRun(
      `招标编号：${FACTS.bidNo}    ${FACTS.project}投标文件    投标人：${FACTS.company}`,
    ) +
    `</w:p></w:hdr>`
  );
}

function footerXml() {
  return (
    `${xmlDecl}<w:ftr xmlns:w="${wordNamespaces.w}">` +
    `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>` +
    wordRun("第 ") +
    `<w:r><w:fldChar w:fldCharType="begin"/></w:r>` +
    `<w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>` +
    `<w:r><w:fldChar w:fldCharType="separate"/></w:r>` +
    wordRun("1") +
    `<w:r><w:fldChar w:fldCharType="end"/></w:r>` +
    wordRun(" 页") +
    `</w:p></w:ftr>`
  );
}

function cover() {
  return (
    p("投 标 文 件", "Title") +
    p(FACTS.project, "Title") +
    p("（施工）") +
    p("") +
    table(
      ["项目", "内容"],
      [
        ["招标项目编号", FACTS.bidNo],
        ["招标人", FACTS.purchaser],
        ["投标人", FACTS.company],
        ["项目经理", `${FACTS.manager}（一级建造师 ${FACTS.managerReg}）`],
        ["投标总报价", `${FACTS.totalUpper}（¥${money(FACTS.total)} 元）`],
        ["工期", `${FACTS.duration} 日历天`],
        ["质量标准", FACTS.quality],
        ["工程建设地点", FACTS.site],
      ],
    ) +
    p(`编制日期：${FACTS.date}`) +
    p("（本套件为虚构施工企业演示文件，不得用于真实投标。）")
  );
}

function toc() {
  const items = [
    "封面",
    "一、投标函",
    "二、投标函附录",
    "三、法定代表人身份证明",
    "四、授权委托书",
    "五、投标保证金",
    "六、已标价工程量清单",
    "七、资格审查资料",
    "八、施工组织设计",
  ];
  return (
    p("目录", "Title") +
    items.map((title, i) => p(`${i + 1}.  ${title}`)).join("")
  );
}

function bidLetter() {
  return (
    p("一、投标函", "Heading1") +
    p(`致：${FACTS.purchaser}`) +
    p(
      `1．我方已仔细研究了${FACTS.project}施工标段施工招标文件的全部内容，愿意以人民币（大写）${FACTS.totalUpper}（￥${money(FACTS.total)}元）的投标总报价，工期${FACTS.duration}日历天（其中各关键节点的工期要求为无），按合同约定实施和完成承包工程，修补工程中的任何缺陷，工程质量达到${FACTS.quality}标准。`,
    ) +
    p("2．我方承诺在投标有效期内不修改、撤销投标文件。") +
    p(
      `3. 随同本投标函提交投标保证金一份，金额为人民币（大写）${FACTS.bondUpper}（￥${money(FACTS.bond)}元）。`,
    ) +
    p("4．如中标，我方承诺：") +
    p(
      `（1）将派出${FACTS.manager}（${FACTS.managerReg}）为本项目的项目负责人。`,
    ) +
    p("（2）在收到中标通知书后，在中标通知书规定的期限内与你方签订合同。") +
    p("（3）随同本投标函递交的投标函附录属于合同文件的组成部分。") +
    p("（4）按照招标文件规定向你方递交履约担保。") +
    p("（5）在合同约定的期限内完成并移交全部合同工程。") +
    p("（6）按月足额支付工人工资。") +
    p(
      "（7）政府审计部门要求对我方收取的工程款资金流向进行延伸审计的，我方无条件接受延伸审计并主动配合。",
    ) +
    p(
      "5．我方已对所递交的投标文件及其有关资料（包括第三方提供的资料）的真实性进行了审查，保证其内容完整、真实和准确，若存在虚假，同意招标人或行政主管部门按照弄虚作假进行处理。同时，声明不存在招标文件第 2 章投标须知第 4.3 款（第 10 项除外）规定的任何一种情形。",
    ) +
    p(
      "6.一旦我司该工程中标，将严格按照泉州市、晋江市建筑垃圾和渣土运输管理规定，委托已纳入市渣土车安全管控平台目录且具备道路运输经营许可证的企业承运，落实车厢密闭、净车出场等文明施工措施。",
    ) +
    p(
      "7.本工程若需建筑起重机械租赁、安装、拆卸、维修、保养等“一体化”服务业务，一旦我方中标，如我方不具备“建机一体化”服务业务资格，承诺按闽建筑〔2012〕35 号文及闽建筑〔2013〕12 号文要求选用建机一体化企业，并按规定将分包合同送主管部门备案。",
    ) +
    p(
      "8.一旦我司该工程中标，我方承诺严格执行《关于推进工程建设项目劳务实名制管理工作的通知》（闽建筑〔2016〕34 号）规定，加强工程项目劳务工人实名制组织管理。",
    ) +
    p(
      "9. 我方承诺在近三年内，我司及我司法定代表人、拟派出项目负责人不存在行贿犯罪行为。否则，自愿放弃中标资格。",
    ) +
    p("10. 其他补充说明：无。") +
    p(`投标人：${FACTS.company}（盖单位公章）`) +
    p(`法定代表人或其委托代理人：${FACTS.legal}（盖章）`) +
    p("法定代表人或其委托代理人手机号码：（虚构演示，不填写真实号码）") +
    p(`地址：${FACTS.address}`) +
    p("传真：无") +
    p("邮政编码：362000") +
    p(FACTS.date)
  );
}

function appendix() {
  const performance = Math.round(FACTS.total * 0.1);
  return (
    p("二、投标函附录", "Heading1") +
    table(
      ["序号", "项目内容", "合同条款号", "约定内容"],
      [
        ["1", "缺陷责任期", "15.2", `${FACTS.defectMonths} 个月`],
        [
          "2",
          "承包人履约担保金额",
          "3.7",
          `为中标合同价的 10%，即 ${money(performance)} 元`,
        ],
        [
          "3",
          "分包",
          "3.5.1",
          "除专用合同条款第 3.5.2 项约定的允许分包外，其余工程均不得分包。主体结构、关键性工作范围：主体结构工程。",
        ],
        ["4", "工期", "1.1.4.3", `${FACTS.duration} 日历天`],
        ["5", "质量标准", "5.1", FACTS.quality],
      ],
    )
  );
}

function identityAndAuth() {
  return (
    p("三、法定代表人身份证明", "Heading1") +
    p(`投标人名称：${FACTS.company}`) +
    p(`单位性质：有限责任公司（虚构）`) +
    p(`地址：${FACTS.address}`) +
    p(`成立时间：2009年3月`) +
    p(`经营期限：长期`) +
    p(`姓名：${FACTS.legal}`) +
    p("性别：男") +
    p("年龄：52") +
    p("职务：董事长兼法定代表人") +
    p("系闽南宏屹建设集团有限公司的法定代表人。") +
    p("特此证明。") +
    p(`投标人：${FACTS.company}（盖单位公章）`) +
    p(FACTS.date) +
    p("四、授权委托书", "Heading1") +
    p(
      `本人${FACTS.legal}（姓名）系${FACTS.company}（投标人名称）的法定代表人，现委托${FACTS.agent}（姓名）为我方代理人。代理人根据授权，以我方名义签署、澄清、说明、补正、递交、撤回、修改${FACTS.project}投标文件、签订合同和处理有关事宜，其法律后果由我方承担。`,
    ) +
    p("委托期限：自本委托书签署之日起至投标有效期结束。") +
    p("代理人无转委托权。") +
    p(`投标人：${FACTS.company}（盖单位公章）`) +
    p(`法定代表人：${FACTS.legal}（签字）`) +
    p(`委托代理人：${FACTS.agent}（签字）`) +
    p(FACTS.date)
  );
}

function bond() {
  return (
    p("五、投标保证金", "Heading1") +
    p(
      `我方已按招标文件规定提交投标保证金人民币（大写）${FACTS.bondUpper}（￥${money(FACTS.bond)}元），电汇备注注明招标编号${FACTS.bidNo}。收款账户名称：晋江市建设工程招标投标中心。`,
    ) +
    p("本页后附银行转账回单复印件（虚构演示，以网关生成占位图代替）。")
  );
}

function billOfQuantities() {
  const partSum = PART_ITEMS.reduce((n, item) => n + item.amount, 0);
  const measureSum = MEASURE_ITEMS.reduce((n, item) => n + item.amount, 0);
  const otherSum = OTHER_ITEMS.reduce((n, item) => n + item.amount, 0);
  const fees = 5_246_500;
  const tax = 16_159_220;
  if (partSum !== 176_492_260) throw new Error("分部分项合计应为 176492260");
  if (measureSum !== 8_394_400) throw new Error("措施项目合计应为 8394400");
  if (otherSum !== 3_567_620) throw new Error("其他项目合计应为 3567620");
  if (partSum + measureSum + otherSum + fees + tax !== FACTS.total)
    throw new Error("清单五项合计必须等于投标总价");
  return (
    p("六、已标价工程量清单", "Heading1") +
    p("投标总价", "Heading2") +
    table(
      ["费用名称", "金额（元）"],
      [
        ["分部分项工程费", money(partSum)],
        ["措施项目费", money(measureSum)],
        ["其他项目费", money(otherSum)],
        ["规费", money(fees)],
        ["税金", money(tax)],
        ["投标总价（小写）", money(FACTS.total)],
        ["投标总价（大写）", FACTS.totalUpper],
      ],
    ) +
    p("分部分项工程量清单计价表", "Heading2") +
    p(`工程名称：${FACTS.project}    招标编号：${FACTS.bidNo}`) +
    table(
      [
        "序号",
        "项目编码",
        "项目名称",
        "计量单位",
        "工程量",
        "综合单价（元）",
        "合价（元）",
      ],
      PART_ITEMS.map((item, i) => [
        String(i + 1),
        item.code,
        item.name,
        item.unit,
        item.qty,
        unitPrice(item.amount, item.qty),
        money(item.amount),
      ]).concat([["", "", "本页小计", "", "", "", money(partSum)]]),
    ) +
    p("措施项目清单计价表", "Heading2") +
    table(
      ["序号", "项目名称", "金额（元）"],
      MEASURE_ITEMS.map((item, i) => [
        String(i + 1),
        item.name,
        money(item.amount),
      ]).concat([["", "合计", money(measureSum)]]),
    ) +
    p("其他项目清单计价表", "Heading2") +
    table(
      ["序号", "项目名称", "金额（元）"],
      OTHER_ITEMS.map((item, i) => [
        String(i + 1),
        item.name,
        money(item.amount),
      ]).concat([["", "合计", money(otherSum)]]),
    ) +
    p("规费、税金项目清单计价表", "Heading2") +
    table(
      ["序号", "项目名称", "金额（元）"],
      [
        ["1", "规费", money(fees)],
        ["2", "税金", money(tax)],
        ["", "合计", money(fees + tax)],
      ],
    )
  );
}

function qualification(images: ImagePart[]) {
  const certImages = images.filter((image) =>
    /营业执照|资质|安全生产许可证|建造师|B证|授权/.test(image.title),
  );
  return (
    p("七、资格审查资料", "Heading1") +
    p("（一）投标人基本情况表", "Heading2") +
    table(
      ["项目", "内容"],
      [
        ["投标人名称", FACTS.company],
        ["统一社会信用代码", FACTS.creditCode],
        ["法定代表人", FACTS.legal],
        ["注册资本", "30000 万元（虚构）"],
        ["注册地址", FACTS.address],
        ["资质等级", "建筑工程施工总承包贰级（虚构）"],
        ["安全生产许可证", "（闽）JZ 安许证字〔虚构〕XXXX"],
        ["成立时间", "2009年3月"],
        ["在册一级建造师", "18 人（虚构）"],
      ],
    ) +
    p("（二）近年完成的类似项目情况表", "Heading2") +
    table(
      ["序号", "项目名称", "发包人", "合同金额（万元）", "竣工时间"],
      WORKS.map((row, i) => [String(i + 1), ...row]),
    ) +
    p("（三）拟委任的项目经理简历表", "Heading2") +
    table(
      ["项目", "内容"],
      [
        ["姓名", FACTS.manager],
        ["职务", "项目经理"],
        ["职称", "工程师"],
        ["学历", "本科（建筑工程）"],
        ["执业资格", `一级建造师（建筑工程）注册编号 ${FACTS.managerReg}`],
        ["安全生产考核", `B证 ${FACTS.managerB}`],
        ["从业年限", "16 年"],
        ["拟任本项目岗位", "项目经理（项目负责人）"],
      ],
    ) +
    p("（四）拟派项目管理机构", "Heading2") +
    table(
      ["序号", "岗位", "姓名", "执业或岗位证书", "从业年限"],
      STAFF.map((row, i) => [
        String(i + 1),
        row.post,
        row.name,
        row.cert,
        row.years,
      ]),
    ) +
    p("（五）资格证照附件（虚构演示）", "Heading2") +
    certImages.map(imageXml).join("")
  );
}

function orgDesign(chapters: OrgChapter[]) {
  return (
    p("八、施工组织设计", "Heading1") +
    chapters
      .map(
        (chapter) =>
          p(chapter.title, "Heading2") +
          chapter.paragraphs.map((paragraph) => p(paragraph)).join(""),
      )
      .join("")
  );
}

async function buildDocx(org: OrgChapter[], images: ImagePart[], dest: string) {
  const zip = new JSZip();
  const body =
    cover() +
    pageBreak() +
    toc() +
    pageBreak() +
    bidLetter() +
    pageBreak() +
    appendix() +
    pageBreak() +
    identityAndAuth() +
    pageBreak() +
    bond() +
    images
      .filter((image) => image.title.includes("保证金"))
      .map(imageXml)
      .join("") +
    pageBreak() +
    billOfQuantities() +
    pageBreak() +
    qualification(images) +
    pageBreak() +
    orgDesign(org);
  const imageTypes = [
    ...new Map(
      images.map((image) => [image.extension, image.contentType]),
    ).entries(),
  ]
    .map(
      ([extension, contentType]) =>
        `<Default Extension="${extension}" ContentType="${contentType}"/>`,
    )
    .join("");
  const imageRels = images
    .map(
      (image) =>
        `<Relationship Id="${image.relationshipId}" Type="${wordNamespaces.r}/image" Target="media/${image.id}.${image.extension}"/>`,
    )
    .join("");
  const headerId = `rId${images.length + 2}`;
  const footerId = `rId${images.length + 3}`;
  zip.file(
    "[Content_Types].xml",
    `${xmlDecl}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${imageTypes}<Override PartName="/word/document.xml" ContentType="${mime}document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${mime}styles+xml"/><Override PartName="/word/header1.xml" ContentType="${mime}header+xml"/><Override PartName="/word/footer1.xml" ContentType="${mime}footer+xml"/></Types>`,
  );
  zip.file(
    "_rels/.rels",
    `${xmlDecl}<Relationships xmlns="${relationNs}"><Relationship Id="rId1" Type="${wordNamespaces.r}/officeDocument" Target="word/document.xml"/></Relationships>`,
  );
  zip.file(
    "word/_rels/document.xml.rels",
    `${xmlDecl}<Relationships xmlns="${relationNs}"><Relationship Id="rId1" Type="${wordNamespaces.r}/styles" Target="styles.xml"/>${imageRels}<Relationship Id="${headerId}" Type="${wordNamespaces.r}/header" Target="header1.xml"/><Relationship Id="${footerId}" Type="${wordNamespaces.r}/footer" Target="footer1.xml"/></Relationships>`,
  );
  zip.file(
    "word/styles.xml",
    `${xmlDecl}<w:styles xmlns:w="${wordNamespaces.w}"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/><w:ind w:firstLine="480"/></w:pPr><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体"/><w:sz w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="DraftTitle"><w:name w:val="Draft Title"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:firstLine="0"/><w:jc w:val="center"/><w:spacing w:before="200" w:after="200"/></w:pPr><w:rPr><w:b/><w:sz w:val="44"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:ind w:firstLine="0"/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="0"/><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:ind w:firstLine="0"/><w:spacing w:before="160" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style></w:styles>`,
  );
  zip.file("word/header1.xml", headerXml());
  zip.file("word/footer1.xml", footerXml());
  for (const image of images)
    zip.file(`word/media/${image.id}.${image.extension}`, image.bytes);
  const { w, r, wp, a, pic } = wordNamespaces;
  const sect =
    `<w:sectPr><w:headerReference w:type="default" r:id="${headerId}"/><w:footerReference w:type="default" r:id="${footerId}"/>` +
    `<w:pgSz w:w="${PAGE.w}" w:h="${PAGE.h}"/><w:pgMar w:top="${PAGE.m}" w:right="${PAGE.m}" w:bottom="${PAGE.m}" w:left="${PAGE.m}" w:header="720" w:footer="720"/></w:sectPr>`;
  zip.file(
    "word/document.xml",
    `${xmlDecl}<w:document xmlns:w="${w}" xmlns:r="${r}" xmlns:wp="${wp}" xmlns:a="${a}" xmlns:pic="${pic}"><w:body>${body}${sect}</w:body></w:document>`,
  );
  writeFileSync(
    dest,
    await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }),
  );
}

async function main() {
  const keys = readGatewayKeys();
  TEXT_KEY = keys.textKey;
  IMAGE_KEY = keys.imageKey;
  const exportDir = resolve("测试项目/导出");
  const outDir = resolve(
    "test-results/wuli",
    new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19),
    "chapter8",
  );
  mkdirSync(exportDir, { recursive: true });
  mkdirSync(join(outDir, "images"), { recursive: true });
  say("## 第八章合册\n");
  const partSum = PART_ITEMS.reduce((n, item) => n + item.amount, 0);
  say(`- 分部分项 ${partSum}，投标总价 ${FACTS.total}`);

  const orgPrompt = `你是施工投标文件编写人。为福建省晋江「${FACTS.project}」写施工组织设计。只返回JSON：{"chapters":[{"title":"章节名","paragraphs":["段落","段落"]}]}。
必须按下列标题逐章写，每章至少2段、每段不少于120字，结合本工程数据，禁止【待填写】【待核实】【待复核】，禁止电话邮箱银行账号：
工程概况与编制依据；施工重点难点及对策；工程管理与安全文明施工对策；危大工程：基坑及深基坑；危大工程：模板及支撑体系；危大工程：起重吊装及起重机械；危大工程：脚手架工程；危大工程：建筑幕墙安装；危大工程：钢结构网架索膜；危大工程：人工挖孔桩；危大工程：装配式混凝土预制构件安装；绿色建筑等级要求；质量保证措施；工程进度计划；资源配置与劳动力计划。
工程数据：地点${FACTS.site}，招标人${FACTS.purchaser}，编号${FACTS.bidNo}，总建筑面积${FACTS.area}㎡，地下16577.24㎡，1-1#地上15层高68.45米，1-2#地上19层高75.45米装配式，1-3#和1-4#地上3层，基坑最大开挖9.25米，人防甲类核六常六级，工期${FACTS.duration}日历天（定额${FACTS.quotaDuration}），质量${FACTS.quality}，项目经理${FACTS.manager}，投标人${FACTS.company}，投标总价${FACTS.total}元。全部为虚构演示。`;

  const imageJobs = [
    [
      "营业执照",
      "虚构演示用的中国营业执照占位图，公司名闽南宏屹建设集团有限公司，统一社会信用代码91350582MA33XXXX0X，红色公章，醒目标注虚构演示不得用于真实投标，证件扫描风格，白色背景",
    ],
    [
      "建筑工程施工总承包贰级资质证书",
      "虚构演示用的中国建筑工程施工总承包贰级资质证书，闽南宏屹建设集团有限公司，红色印章，醒目标注虚构演示不得用于真实投标，证书扫描风格",
    ],
    [
      "安全生产许可证",
      "虚构演示用的建筑施工企业安全生产许可证，闽南宏屹建设集团有限公司，红色印章，醒目标注虚构演示不得用于真实投标",
    ],
    [
      "黄启铭一级建造师注册证书",
      "虚构演示用的一级建造师注册证书，姓名黄启铭，专业建筑工程，注册号闽1352108XXXX，闽南宏屹建设集团有限公司，醒目标注虚构演示不得用于真实投标",
    ],
    [
      "黄启铭安全生产考核合格证书B证",
      "虚构演示用的建筑施工企业项目负责人安全生产考核合格证书B证，姓名黄启铭，编号闽建安B（2024）000XXX，醒目标注虚构演示不得用于真实投标",
    ],
    [
      "投标保证金转账回单",
      "虚构演示用的银行电子转账回单，金额500000元，备注晋建施招20260922030，收款人晋江市建设工程招标投标中心，醒目标注虚构演示不得用于真实投标",
    ],
  ] as const;

  const cachedImages = resolve(
    "test-results/wuli/2026-12-26T00-46-33/chapter8/images",
  );
  const [orgCall, ...imagePaths] = await Promise.all([
    liveTextCall("施工组织设计", orgPrompt),
    ...imageJobs.map(([title, prompt]) => {
      const cached = join(cachedImages, `${title}.png`);
      if (existsSync(cached)) {
        say(`- 图像「${title}」：复用本轮网关已生成文件`);
        return Promise.resolve(cached);
      }
      return liveImageCall(
        title,
        prompt,
        join(outDir, "images", `${title}.png`),
      );
    }),
  ]);

  const parsed = parseJsonObject(orgCall.content);
  const generated = Array.isArray(parsed?.chapters)
    ? (parsed.chapters as unknown[])
        .map((row) => {
          if (!row || typeof row !== "object") return;
          const item = row as { title?: unknown; paragraphs?: unknown };
          const title = typeof item.title === "string" ? item.title.trim() : "";
          const paragraphs = Array.isArray(item.paragraphs)
            ? item.paragraphs.filter(
                (line): line is string =>
                  typeof line === "string" && line.trim().length > 0,
              )
            : [];
          return title ? { title, paragraphs } : undefined;
        })
        .filter((row): row is OrgChapter => Boolean(row))
    : undefined;
  const org = mergeOrg(generated);
  say(
    `- 施工组织设计 ${org.length} 章（网关${orgCall.ok ? "已用" : "回退本地"}）`,
  );

  const images: ImagePart[] = [];
  let drawingId = 0;
  for (const [index, path] of imagePaths.entries()) {
    if (!path) continue;
    const bytes = readFileSync(path);
    const info = readImageInfo(bytes);
    if (!info || (info.format !== "png" && info.format !== "jpeg")) continue;
    const jpeg = info.format === "jpeg";
    drawingId += 1;
    images.push({
      id: `img${drawingId}`,
      title: imageJobs[index][0],
      bytes,
      width: info.width,
      height: info.height,
      relationshipId: `rId${drawingId + 1}`,
      drawingId,
      extension: jpeg ? "jpg" : "png",
      contentType: jpeg ? "image/jpeg" : "image/png",
    });
  }
  say(`- 嵌入证照图 ${images.length} 张`);

  const dest = join(outDir, "五里高新园商办综合体-投标文件合册.docx");
  await buildDocx(org, images, dest);
  const userCopy = join(exportDir, "五里高新园商办综合体-投标文件合册.docx");
  const draftCopy = join(exportDir, "五里高新园商办综合体-投标文件草稿.docx");
  copyFileSync(dest, userCopy);
  copyFileSync(dest, draftCopy);

  const zip = await JSZip.loadAsync(readFileSync(dest));
  const document = await zip.file("word/document.xml")?.async("string");
  if (!document) throw new Error("写出的合册缺少 word/document.xml");
  const inspect = volumeInspection(document);
  const report = {
    dest,
    userCopy,
    gateway: GATEWAY,
    textModel: TEXT_MODEL,
    imageModel: IMAGE_MODEL,
    orgChapters: org.map((item) => item.title),
    images: images.map((image) => image.title),
    inspect,
  };
  writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 2));
  say(`- 写出：${dest}`);
  say(`- 用户副本：${userCopy}`);
  say(`- 核对：${JSON.stringify(inspect)}`);
  const failed = Object.entries(inspect)
    .filter(([key, value]) =>
      key === "blankInLetter" ? value === true : value === false || value === 0,
    )
    .map(([key]) => key);
  if (failed.length) throw new Error("合册正文核对未过：" + failed.join("、"));
}

if (process.argv[1]?.includes("wuli-chapter8-volume")) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
