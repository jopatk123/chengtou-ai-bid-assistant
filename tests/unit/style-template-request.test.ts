import { expect, test } from "vitest";
import { BUILTIN_STYLE_TEMPLATES } from "../../apps/desktop/src/main/modules/library/builtin-style-templates";
import {
  normalizeSaveStyleTemplateRequest,
  normalizeStyleTemplateConfig,
} from "../../apps/desktop/src/main/modules/library/style-template-request";

const base = structuredClone(BUILTIN_STYLE_TEMPLATES[0].config);

function request(config: unknown = base, style: Record<string, unknown> = {}) {
  return { style: { name: "自定义样式", config, ...style } };
}

function configInvalid(field: string) {
  return { status: "invalid", reason: "config_invalid", field };
}

test("内置模板配置全部通过校验", () => {
  for (const builtin of BUILTIN_STYLE_TEMPLATES) {
    expect(normalizeStyleTemplateConfig(builtin.config)).toEqual({
      ok: true,
      value: builtin.config,
    });
  }
});

test("非对象请求与缺少 style 的请求按格式错误拒绝", () => {
  for (const value of [null, undefined, "样式", 1, [], true]) {
    expect(normalizeSaveStyleTemplateRequest(value)).toEqual({
      status: "invalid",
      reason: "malformed",
    });
  }
  expect(normalizeSaveStyleTemplateRequest({ style: "样式" })).toEqual({
    status: "invalid",
    reason: "malformed",
  });
  expect(
    normalizeSaveStyleTemplateRequest({ style: { name: "自定义样式" } }),
  ).toEqual(configInvalid("config"));
});

test("合法请求保留配置取值，名称去除首尾空白", () => {
  expect(
    normalizeSaveStyleTemplateRequest(
      request(base, { name: "  自定义样式  " }),
    ),
  ).toEqual({
    status: "ready",
    style: { id: null, name: "自定义样式", config: base },
  });
});

test("填写 ID 表示覆盖该模板，ID 非字符串时按格式错误拒绝", () => {
  const result = normalizeSaveStyleTemplateRequest(
    request(base, { id: " st-1 " }),
  );
  expect(result.status).toBe("ready");
  if (result.status !== "ready") return;
  expect(result.style.id).toBe("st-1");
  for (const id of ["", "   ", 1, {}]) {
    expect(normalizeSaveStyleTemplateRequest(request(base, { id }))).toEqual({
      status: "invalid",
      reason: "malformed",
    });
  }
});

test("模板名称必填，超长给出原因", () => {
  for (const name of ["", "   ", undefined, null, 1]) {
    expect(normalizeSaveStyleTemplateRequest(request(base, { name }))).toEqual({
      status: "invalid",
      reason: "name_required",
    });
  }
  expect(
    normalizeSaveStyleTemplateRequest(
      request(base, { name: "名".repeat(201) }),
    ),
  ).toEqual({ status: "invalid", reason: "field_too_long" });
});

test("多余的配置键被忽略，入库配置保持规范形状", () => {
  const config = {
    ...base,
    unknown: true,
    page: { ...base.page, gutterMm: 5 },
  };
  const result = normalizeSaveStyleTemplateRequest(request(config));
  expect(result.status).toBe("ready");
  if (result.status !== "ready") return;
  expect(result.style.config).toEqual(base);
});

test("数值越界按配置项路径报错", () => {
  const cases: [unknown, string][] = [
    [{ ...base, body: { ...base.body, sizePt: 5 } }, "body.sizePt"],
    [{ ...base, body: { ...base.body, sizePt: Number.NaN } }, "body.sizePt"],
    [{ ...base, body: { ...base.body, sizePt: "12" } }, "body.sizePt"],
    [
      { ...base, body: { ...base.body, spaceAfterPt: -1 } },
      "body.spaceAfterPt",
    ],
    [
      { ...base, body: { ...base.body, firstLineIndentChars: 11 } },
      "body.firstLineIndentChars",
    ],
    [{ ...base, page: { ...base.page, marginTopMm: 101 } }, "page.marginTopMm"],
    [
      {
        ...base,
        headings: [
          base.headings[0],
          { ...base.headings[1], sizePt: 80 },
          base.headings[2],
        ],
      },
      "headings.1.sizePt",
    ],
    [
      { ...base, pageNumber: { ...base.pageNumber, startAt: 0 } },
      "pageNumber.startAt",
    ],
    [
      { ...base, pageNumber: { ...base.pageNumber, startAt: 1.5 } },
      "pageNumber.startAt",
    ],
  ];
  for (const [config, field] of cases) {
    expect(normalizeSaveStyleTemplateRequest(request(config))).toEqual(
      configInvalid(field),
    );
  }
});

test("行距取值范围取决于模式", () => {
  const exact = { ...base.body, lineSpacingMode: "exact", lineSpacing: 28 };
  const multiple = {
    ...base.body,
    lineSpacingMode: "multiple",
    lineSpacing: 1.5,
  };
  expect(
    normalizeSaveStyleTemplateRequest(request({ ...base, body: exact })),
  ).toMatchObject({ status: "ready" });
  expect(
    normalizeSaveStyleTemplateRequest(request({ ...base, body: multiple })),
  ).toMatchObject({ status: "ready" });
  expect(
    normalizeSaveStyleTemplateRequest(
      request({ ...base, body: { ...exact, lineSpacing: 1.5 } }),
    ),
  ).toEqual(configInvalid("body.lineSpacing"));
  expect(
    normalizeSaveStyleTemplateRequest(
      request({ ...base, body: { ...multiple, lineSpacing: 28 } }),
    ),
  ).toEqual(configInvalid("body.lineSpacing"));
});

test("枚举、布尔与必填字体分别报错", () => {
  const cases: [unknown, string][] = [
    [{ ...base, page: { ...base.page, size: "A5" } }, "page.size"],
    [
      { ...base, page: { ...base.page, orientation: "斜向" } },
      "page.orientation",
    ],
    [{ ...base, body: { ...base.body, align: "middle" } }, "body.align"],
    [{ ...base, body: { ...base.body, bold: "yes" } }, "body.bold"],
    [
      { ...base, body: { ...base.body, fontEastAsia: "  " } },
      "body.fontEastAsia",
    ],
    [{ ...base, body: { ...base.body, fontLatin: 5 } }, "body.fontLatin"],
    [{ ...base, header: { ...base.header, align: "top" } }, "header.align"],
    [{ ...base, header: { ...base.header, text: 5 } }, "header.text"],
    [{ ...base, footer: { text: null, align: 1 } }, "footer.align"],
    [
      { ...base, pageNumber: { ...base.pageNumber, format: "chinese" } },
      "pageNumber.format",
    ],
    [
      { ...base, pageNumber: { ...base.pageNumber, enabled: 1 } },
      "pageNumber.enabled",
    ],
    [
      { ...base, pageNumber: { ...base.pageNumber, frontMatterNumbered: 1 } },
      "pageNumber.frontMatterNumbered",
    ],
  ];
  for (const [config, field] of cases) {
    expect(normalizeSaveStyleTemplateRequest(request(config))).toEqual(
      configInvalid(field),
    );
  }
});

test("标题必须正好三级，页眉页脚文字可留空", () => {
  for (const headings of [
    base.headings.slice(0, 2),
    [...base.headings, base.headings[0]],
    "黑体",
    null,
  ]) {
    expect(
      normalizeSaveStyleTemplateRequest(request({ ...base, headings })),
    ).toEqual(configInvalid("headings"));
  }
  const result = normalizeSaveStyleTemplateRequest(
    request({
      ...base,
      header: { text: "  ", align: "center" },
      footer: { text: "第 X 页", align: "right" },
    }),
  );
  expect(result.status).toBe("ready");
  if (result.status !== "ready") return;
  expect(result.style.config.header).toEqual({ text: null, align: "center" });
  expect(result.style.config.footer).toEqual({
    text: "第 X 页",
    align: "right",
  });
});

test("页边距之和必须留出版心，横向按宽高互换核对", () => {
  // B5 短边 176、长边 250；单边上限 100 毫米，A4 不会触发，核对以 B5 为例。
  const page = { ...base.page, size: "B5" };
  expect(
    normalizeSaveStyleTemplateRequest(
      request({
        ...base,
        page: { ...page, marginLeftMm: 88, marginRightMm: 88 },
      }),
    ),
  ).toEqual(configInvalid("page"));
  expect(
    normalizeSaveStyleTemplateRequest(
      request({
        ...base,
        page: {
          ...page,
          orientation: "landscape",
          marginLeftMm: 88,
          marginRightMm: 88,
          marginTopMm: 88,
          marginBottomMm: 88,
        },
      }),
    ),
  ).toEqual(configInvalid("page"));
  expect(
    normalizeSaveStyleTemplateRequest(
      request({
        ...base,
        page: {
          ...page,
          orientation: "landscape",
          marginLeftMm: 88,
          marginRightMm: 88,
          marginTopMm: 80,
          marginBottomMm: 80,
        },
      }),
    ),
  ).toMatchObject({ status: "ready" });
});

test("拒绝会导致 Word 预览或导出失败的控制字符", () => {
  const invalid = "文字" + String.fromCharCode(1);
  expect(
    normalizeSaveStyleTemplateRequest(
      request({ ...base, footer: { ...base.footer, text: invalid } }),
    ),
  ).toEqual(configInvalid("footer.text"));
  expect(
    normalizeSaveStyleTemplateRequest(
      request({ ...base, body: { ...base.body, fontLatin: invalid } }),
    ),
  ).toEqual(configInvalid("body.fontLatin"));
});
