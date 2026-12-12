import {
  STYLE_LIMITS,
  STYLE_PAGE_DIMENSIONS_MM,
  type SaveStyleTemplateRequest,
  type StyleAlignment,
  type StyleLineSpacingMode,
  type StyleOrientation,
  type StylePageNumberFormat,
  type StylePageSize,
  type StyleTemplate,
  type StyleTemplateConfig,
  type StyleTemplateDraft,
  type StyleTextFormat,
} from "@chengtou/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { Input, Select } from "../../components/Input";
import { Notice } from "../../components/Notice";

const TEXT_FORMAT_PATHS = [
  "body",
  "headings.0",
  "headings.1",
  "headings.2",
] as const;

type TextFormatPath = (typeof TEXT_FORMAT_PATHS)[number];

function readTextFormat(
  config: StyleTemplateConfig,
  path: TextFormatPath,
): StyleTextFormat {
  return path === "body"
    ? config.body
    : (config.headings[Number(path.slice(-1))] ?? config.body);
}

const TEXT_FORMAT_TITLES: Record<TextFormatPath, string> = {
  body: "正文",
  "headings.0": "一级标题",
  "headings.1": "二级标题",
  "headings.2": "三级标题",
};

const ALIGN_OPTIONS: [StyleAlignment, string][] = [
  ["left", "左对齐"],
  ["center", "居中"],
  ["right", "右对齐"],
  ["justify", "两端对齐"],
];

const LINE_SPACING_OPTIONS: [StyleLineSpacingMode, string][] = [
  ["multiple", "倍数"],
  ["exact", "固定值（磅）"],
];

const PAGE_SIZE_OPTIONS: [StylePageSize, string][] = [
  ["A4", "A4"],
  ["A3", "A3"],
  ["B5", "B5"],
  ["Letter", "Letter"],
];

const ORIENTATION_OPTIONS: [StyleOrientation, string][] = [
  ["portrait", "纵向"],
  ["landscape", "横向"],
];

const PAGE_NUMBER_FORMAT_OPTIONS: [StylePageNumberFormat, string][] = [
  ["arabic", "阿拉伯数字"],
  ["romanLower", "小写罗马数字"],
  ["romanUpper", "大写罗马数字"],
];

const CONTROL = "h-7 text-sm";

type Errors = Record<string, string>;
type Range = { readonly min: number; readonly max: number };

function checkNumber(
  errors: Errors,
  path: string,
  value: number,
  range: Range,
  message: string,
  integer = false,
) {
  if (
    !Number.isFinite(value) ||
    value < range.min ||
    value > range.max ||
    (integer && !Number.isInteger(value))
  )
    errors[path] = message;
}

function checkTextFormat(
  errors: Errors,
  path: TextFormatPath,
  format: StyleTextFormat,
) {
  for (const key of ["fontEastAsia", "fontLatin"] as const) {
    const font = format[key].trim();
    if (!font) errors[`${path}.${key}`] = "请填写字体名";
    else if (font.length > 200)
      errors[`${path}.${key}`] = "字体名不超过 200 个字";
  }
  checkNumber(
    errors,
    `${path}.sizePt`,
    format.sizePt,
    STYLE_LIMITS.sizePt,
    "字号需在 6–72 磅之间",
  );
  checkNumber(
    errors,
    `${path}.spaceBeforePt`,
    format.spaceBeforePt,
    STYLE_LIMITS.spacingPt,
    "段前间距需在 0–72 磅之间",
  );
  checkNumber(
    errors,
    `${path}.spaceAfterPt`,
    format.spaceAfterPt,
    STYLE_LIMITS.spacingPt,
    "段后间距需在 0–72 磅之间",
  );
  const exact = format.lineSpacingMode === "exact";
  checkNumber(
    errors,
    `${path}.lineSpacing`,
    format.lineSpacing,
    exact ? STYLE_LIMITS.lineSpacingExactPt : STYLE_LIMITS.lineSpacingMultiple,
    exact ? "固定行距需在 6–72 磅之间" : "行距倍数需在 0.5–10 之间",
  );
  checkNumber(
    errors,
    `${path}.firstLineIndentChars`,
    format.firstLineIndentChars,
    STYLE_LIMITS.firstLineIndentChars,
    "首行缩进需在 0–10 个字符之间",
  );
}

/** 界面按契约取值范围先行核对，与主进程校验规则一致。 */
function validate(name: string, config: StyleTemplateConfig): Errors {
  const errors: Errors = {};
  if (!name.trim()) errors.name = "请填写模板名称";
  else if (name.trim().length > 200) errors.name = "名称不超过 200 个字";

  const { page } = config;
  const margin = (
    key: "marginTopMm" | "marginRightMm" | "marginBottomMm" | "marginLeftMm",
  ) =>
    checkNumber(
      errors,
      `page.${key}`,
      page[key],
      STYLE_LIMITS.marginMm,
      "边距需在 0–100 毫米之间",
    );
  margin("marginTopMm");
  margin("marginRightMm");
  margin("marginBottomMm");
  margin("marginLeftMm");
  const paper = STYLE_PAGE_DIMENSIONS_MM[page.size];
  const landscape = page.orientation === "landscape";
  const width = landscape ? paper.height : paper.width;
  const height = landscape ? paper.width : paper.height;
  if (
    page.marginLeftMm + page.marginRightMm >= width ||
    page.marginTopMm + page.marginBottomMm >= height
  )
    errors.page = "页边距之和必须小于纸张尺寸";

  for (const path of TEXT_FORMAT_PATHS)
    checkTextFormat(errors, path, readTextFormat(config, path));

  for (const key of ["header", "footer"] as const) {
    const text = config[key].text;
    if (text !== null && text.length > 500)
      errors[`${key}.text`] = "文字不超过 500 个字";
  }
  if (config.pageNumber.enabled)
    checkNumber(
      errors,
      "pageNumber.startAt",
      config.pageNumber.startAt,
      STYLE_LIMITS.pageNumberStart,
      "起始页码需为 1–9999 的整数",
      true,
    );
  return errors;
}

function Control({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-fg-muted">
        {label}
      </label>
      {children}
      {error && <p className="text-2xs text-failed-fg">{error}</p>}
    </div>
  );
}

function TextControl({
  id,
  label,
  value,
  error,
  placeholder,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  error?: string;
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  return (
    <Control id={id} label={label} error={error}>
      <Input
        id={id}
        className={CONTROL}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    </Control>
  );
}

function NumberControl({
  id,
  label,
  value,
  range,
  step = 1,
  error,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  range: Range;
  step?: number;
  error?: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <Control id={id} label={label} error={error}>
      <Input
        id={id}
        type="number"
        className={CONTROL}
        min={range.min}
        max={range.max}
        step={step}
        disabled={disabled}
        value={Number.isFinite(value) ? value : ""}
        onChange={(event) =>
          onChange(
            event.currentTarget.value === ""
              ? Number.NaN
              : Number(event.currentTarget.value),
          )
        }
      />
    </Control>
  );
}

function SelectControl<T extends string>({
  id,
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: T;
  options: [T, string][];
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <Control id={id} label={label}>
      <Select
        id={id}
        className={CONTROL}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value as T)}
      >
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </Select>
    </Control>
  );
}

function CheckControl({
  id,
  label,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-fg-muted">
        {label}
      </label>
      <label className="flex h-7 items-center gap-2 text-sm text-fg">
        <input
          id={id}
          type="checkbox"
          className="size-4 accent-accent"
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.currentTarget.checked)}
        />
        {checked ? "是" : "否"}
      </label>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold text-fg">{title}</h3>
      {children}
    </section>
  );
}

function TextFormatFields({
  path,
  value,
  errors,
  onChange,
}: {
  path: TextFormatPath;
  value: StyleTextFormat;
  errors: Errors;
  onChange: (next: StyleTextFormat) => void;
}) {
  const exact = value.lineSpacingMode === "exact";
  const field = (key: string) => `${path}.${key}`;
  return (
    <Section title={TEXT_FORMAT_TITLES[path]}>
      <div className="grid grid-cols-5 gap-3">
        <TextControl
          id={field("fontEastAsia")}
          label="中文字体"
          value={value.fontEastAsia}
          error={errors[field("fontEastAsia")]}
          onChange={(fontEastAsia) => onChange({ ...value, fontEastAsia })}
        />
        <TextControl
          id={field("fontLatin")}
          label="西文字体"
          value={value.fontLatin}
          error={errors[field("fontLatin")]}
          onChange={(fontLatin) => onChange({ ...value, fontLatin })}
        />
        <NumberControl
          id={field("sizePt")}
          label="字号（磅）"
          value={value.sizePt}
          range={STYLE_LIMITS.sizePt}
          step={0.5}
          error={errors[field("sizePt")]}
          onChange={(sizePt) => onChange({ ...value, sizePt })}
        />
        <SelectControl
          id={field("align")}
          label="对齐"
          value={value.align}
          options={ALIGN_OPTIONS}
          onChange={(align) => onChange({ ...value, align })}
        />
        <CheckControl
          id={field("bold")}
          label="加粗"
          checked={value.bold}
          onChange={(bold) => onChange({ ...value, bold })}
        />
        <NumberControl
          id={field("spaceBeforePt")}
          label="段前（磅）"
          value={value.spaceBeforePt}
          range={STYLE_LIMITS.spacingPt}
          error={errors[field("spaceBeforePt")]}
          onChange={(spaceBeforePt) => onChange({ ...value, spaceBeforePt })}
        />
        <NumberControl
          id={field("spaceAfterPt")}
          label="段后（磅）"
          value={value.spaceAfterPt}
          range={STYLE_LIMITS.spacingPt}
          error={errors[field("spaceAfterPt")]}
          onChange={(spaceAfterPt) => onChange({ ...value, spaceAfterPt })}
        />
        <SelectControl
          id={field("lineSpacingMode")}
          label="行距方式"
          value={value.lineSpacingMode}
          options={LINE_SPACING_OPTIONS}
          onChange={(lineSpacingMode) =>
            onChange({
              ...value,
              lineSpacingMode,
              lineSpacing:
                lineSpacingMode === "exact"
                  ? Math.min(72, Math.round(value.sizePt * 1.5) || 18)
                  : 1.5,
            })
          }
        />
        <NumberControl
          id={field("lineSpacing")}
          label={exact ? "行距（磅）" : "行距（倍）"}
          value={value.lineSpacing}
          range={
            exact
              ? STYLE_LIMITS.lineSpacingExactPt
              : STYLE_LIMITS.lineSpacingMultiple
          }
          step={exact ? 1 : 0.25}
          error={errors[field("lineSpacing")]}
          onChange={(lineSpacing) => onChange({ ...value, lineSpacing })}
        />
        <NumberControl
          id={field("firstLineIndentChars")}
          label="首行缩进（字符）"
          value={value.firstLineIndentChars}
          range={STYLE_LIMITS.firstLineIndentChars}
          step={0.5}
          error={errors[field("firstLineIndentChars")]}
          onChange={(firstLineIndentChars) =>
            onChange({ ...value, firstLineIndentChars })
          }
        />
      </div>
    </Section>
  );
}

/** 表单的起始内容：编辑时是已保存的模板，导入时是未入库的草稿。 */
type StyleTemplateInitial = {
  id?: string;
  name: string;
  config: StyleTemplateConfig;
};

function StyleTemplateForm({
  initial,
  base,
  missing,
  onClose,
}: {
  initial: StyleTemplateInitial | null;
  base: StyleTemplateConfig;
  missing: string[];
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [name, setName] = useState(initial?.name ?? "");
  const [config, setConfig] = useState(() =>
    structuredClone(initial?.config ?? base),
  );
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (request: SaveStyleTemplateRequest) =>
      window.library.saveStyle(request),
    onSuccess(result) {
      if (result.status === "saved") {
        void client.invalidateQueries({ queryKey: ["library"] });
        onClose();
        return;
      }
      if (result.status === "not_found")
        setProblem("模板已不存在，请关闭后重新操作。");
      else if (result.status === "builtin")
        setProblem("内置模板不能直接编辑，请先复制。");
      else if (result.status === "invalid" && result.field)
        setProblem(`样式配置未被接受（${result.field}），请核对后重试。`);
      else setProblem("保存内容不符合要求，请核对后重试。");
    },
    onError: () => setProblem("暂时无法保存样式模板，请重试。"),
  });

  function updateTextFormat(path: TextFormatPath, next: StyleTextFormat) {
    setConfig((current) =>
      path === "body"
        ? { ...current, body: next }
        : {
            ...current,
            headings: current.headings.map((heading, index) =>
              `headings.${index}` === path ? next : heading,
            ),
          },
    );
  }

  function submit() {
    const found = validate(name, config);
    setErrors(found);
    setProblem(null);
    if (Object.keys(found).length > 0) return;
    save.mutate({
      style: {
        ...(initial?.id ? { id: initial.id } : {}),
        name: name.trim(),
        config,
      },
    });
  }

  const { page, pageNumber } = config;
  return (
    <div className="space-y-5">
      {missing.length > 0 && (
        <Notice tone="stale" icon={CircleAlert} title="请核对导入的样式">
          以下项目未能从文档读出，已沿用基准模板，或与原文有出入：
          {missing.join("、")}
        </Notice>
      )}
      <Section title="模板">
        <TextControl
          id="style-name"
          label="模板名称"
          value={name}
          error={errors.name}
          onChange={setName}
        />
      </Section>

      <Section title="页面">
        <div className="grid grid-cols-6 gap-3">
          <SelectControl
            id="page-size"
            label="纸张"
            value={page.size}
            options={PAGE_SIZE_OPTIONS}
            onChange={(size) =>
              setConfig((current) => ({
                ...current,
                page: { ...current.page, size },
              }))
            }
          />
          <SelectControl
            id="page-orientation"
            label="方向"
            value={page.orientation}
            options={ORIENTATION_OPTIONS}
            onChange={(orientation) =>
              setConfig((current) => ({
                ...current,
                page: { ...current.page, orientation },
              }))
            }
          />
          {(
            [
              ["marginTopMm", "上边距（毫米）"],
              ["marginBottomMm", "下边距（毫米）"],
              ["marginLeftMm", "左边距（毫米）"],
              ["marginRightMm", "右边距（毫米）"],
            ] as const
          ).map(([key, label]) => (
            <NumberControl
              key={key}
              id={`page-${key}`}
              label={label}
              value={page[key]}
              range={STYLE_LIMITS.marginMm}
              step={0.1}
              error={errors[`page.${key}`]}
              onChange={(value) =>
                setConfig((current) => ({
                  ...current,
                  page: { ...current.page, [key]: value },
                }))
              }
            />
          ))}
        </div>
        {errors.page && (
          <p className="text-2xs text-failed-fg">{errors.page}</p>
        )}
      </Section>

      {TEXT_FORMAT_PATHS.map((path) => (
        <TextFormatFields
          key={path}
          path={path}
          value={readTextFormat(config, path)}
          errors={errors}
          onChange={(next) => updateTextFormat(path, next)}
        />
      ))}

      <Section title="页眉页脚">
        <div className="grid grid-cols-4 gap-3">
          {(["header", "footer"] as const).map((key) => (
            <div key={key} className="col-span-2 grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <TextControl
                  id={`${key}-text`}
                  label={key === "header" ? "页眉文字" : "页脚文字"}
                  value={config[key].text ?? ""}
                  placeholder="留空则不显示"
                  error={errors[`${key}.text`]}
                  onChange={(text) =>
                    setConfig((current) => ({
                      ...current,
                      [key]: {
                        ...current[key],
                        text: text === "" ? null : text,
                      },
                    }))
                  }
                />
              </div>
              <SelectControl
                id={`${key}-align`}
                label="对齐"
                value={config[key].align}
                options={ALIGN_OPTIONS}
                onChange={(align) =>
                  setConfig((current) => ({
                    ...current,
                    [key]: { ...current[key], align },
                  }))
                }
              />
            </div>
          ))}
        </div>
      </Section>

      <Section title="页码">
        <div className="grid grid-cols-4 gap-3">
          <CheckControl
            id="page-number-enabled"
            label="页脚页码"
            checked={pageNumber.enabled}
            onChange={(enabled) =>
              setConfig((current) => ({
                ...current,
                pageNumber: {
                  ...current.pageNumber,
                  enabled,
                  startAt:
                    Number.isInteger(current.pageNumber.startAt) &&
                    current.pageNumber.startAt >=
                      STYLE_LIMITS.pageNumberStart.min &&
                    current.pageNumber.startAt <=
                      STYLE_LIMITS.pageNumberStart.max
                      ? current.pageNumber.startAt
                      : 1,
                },
              }))
            }
          />
          <SelectControl
            id="page-number-format"
            label="格式"
            value={pageNumber.format}
            options={PAGE_NUMBER_FORMAT_OPTIONS}
            disabled={!pageNumber.enabled}
            onChange={(format) =>
              setConfig((current) => ({
                ...current,
                pageNumber: { ...current.pageNumber, format },
              }))
            }
          />
          <NumberControl
            id="page-number-start"
            label="正文起始页码"
            value={pageNumber.startAt}
            range={STYLE_LIMITS.pageNumberStart}
            error={errors["pageNumber.startAt"]}
            disabled={!pageNumber.enabled}
            onChange={(startAt) =>
              setConfig((current) => ({
                ...current,
                pageNumber: { ...current.pageNumber, startAt },
              }))
            }
          />
          <CheckControl
            id="page-number-front-matter"
            label="前置页编号"
            checked={pageNumber.frontMatterNumbered}
            disabled={!pageNumber.enabled}
            onChange={(frontMatterNumbered) =>
              setConfig((current) => ({
                ...current,
                pageNumber: { ...current.pageNumber, frontMatterNumbered },
              }))
            }
          />
        </div>
        <p className="text-xs text-fg-subtle">
          前置页指目录等正文之前的页面；编号时前置页从 1
          起编，正文始终从起始页码起编。
        </p>
      </Section>

      {problem && (
        <p role="alert" className="text-sm text-failed-fg">
          {problem}
        </p>
      )}
      <div className="flex justify-end gap-2 border-t border-line pt-3">
        <Button onClick={onClose}>取消</Button>
        <Button variant="primary" disabled={save.isPending} onClick={submit}>
          保存
        </Button>
      </div>
    </div>
  );
}

/** 新建时以 `base` 为起始配置；编辑时直接改传入的模板；导入时核对 `draft` 后另存。 */
export function StyleTemplateEditor({
  open,
  style,
  draft,
  missing = [],
  base,
  onOpenChange,
}: {
  open: boolean;
  style: StyleTemplate | null;
  draft?: StyleTemplateDraft | null;
  missing?: string[];
  base: StyleTemplateConfig;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      wide
      title={draft ? "导入 Word 样式" : style ? "编辑样式模板" : "新建样式模板"}
      description={
        draft
          ? "样式来自所选 Word 文件：只读取正文与三级标题的样式和页面设置，不含段落上的直接格式。核对后保存为自定义模板。"
          : "样式模板只描述 Word 页面与样式，不含项目内容；保存后可在列表中预览实际版式。"
      }
    >
      {open && (
        <StyleTemplateForm
          initial={draft ?? style}
          base={base}
          missing={missing}
          onClose={() => onOpenChange(false)}
        />
      )}
    </Dialog>
  );
}
