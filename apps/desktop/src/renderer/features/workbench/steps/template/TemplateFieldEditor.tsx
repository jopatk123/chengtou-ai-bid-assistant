import type { Evidence } from "./applicability";
import { TemplateReview, needsReview } from "./TemplateReview";
import type {
  TemplateChapterPreview,
  TemplateField,
  TemplateFieldKind,
  TemplateFieldPatch,
  TemplateFieldStatus,
  TemplateFillBy,
  TemplateSummary,
} from "@chengtou/contracts";
import { Eye, Pencil, Scissors, Split } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";
import { Field, Input, Select } from "../../../../components/Input";

type Props = {
  evidence: Evidence;
  locked: boolean;
  projectId: string;
  template: TemplateSummary;
  demo: boolean;
  onChanged: () => Promise<unknown> | void;
};

const FILL_BY: { value: TemplateFillBy; label: string }[] = [
  { value: "ai", label: "AI 候选" },
  { value: "manual", label: "人工" },
  { value: "rule", label: "规则" },
];
const KIND: { value: TemplateFieldKind; label: string }[] = [
  { value: "text", label: "文本" },
  { value: "checkbox", label: "勾选" },
  { value: "select", label: "选择" },
  { value: "attachment", label: "附件" },
  { value: "table", label: "表格" },
];
const STATUS_LABEL: Record<TemplateFieldStatus, string> = {
  pending: "待处理",
  filled: "已填",
  unresolved: "无法确定",
  na: "不适用",
  stale: "待复核",
};

/**
 * 字段清单的核对界面（M2-01-05/06）。人的操作都是判断题：采纳/改判填法、
 * 标记不适用、合并同义字段、拆分异义字段、按章预览，最后确认清单。
 */
export function TemplateFieldEditor({
  evidence,
  locked,
  projectId,
  template,
  demo,
  onChanged,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<TemplateField | null>(null);
  const [editForm, setEditForm] = useState<TemplateFieldPatch>({});
  const [merging, setMerging] = useState(false);
  const [mergeName, setMergeName] = useState("");
  const [splitting, setSplitting] = useState<TemplateField | null>(null);
  const [parts, setParts] = useState("");
  const [naField, setNaField] = useState<TemplateField | null>(null);
  const [naReason, setNaReason] = useState("");
  const [preview, setPreview] = useState<TemplateChapterPreview | null>(null);

  const [filter, setFilter] = useState(
    template.fields.length ? "chapters" : "all",
  );
  const [batch, setBatch] = useState<TemplateField[]>([]);
  const visible = template.fields.filter(
    (field) =>
      filter === "all" ||
      (filter === "review" && needsReview(field)) ||
      (filter === "sign" && field.signature) ||
      (filter === "attachment" && field.kind === "attachment") ||
      filter === "chapter:" + field.chapterId,
  );
  const confirmed = template.status === "confirmed";
  const editable = !confirmed && !demo && !locked;

  async function act(call: () => Promise<unknown>, close: () => void) {
    setBusy(true);
    setError("");
    try {
      await call();
      await onChanged();
      close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "操作失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  const closeEdit = () => {
    setEditing(null);
    setEditForm({});
  };
  const openEdit = (field: TemplateField) => {
    setEditing(field);
    setEditForm({
      name: field.name,
      fillBy: field.fillBy,
      kind: field.kind,
      chapterId: field.chapterId,
      required: field.required,
      signature: field.signature,
      instruction: field.instruction ?? null,
    });
  };
  const closeMerge = () => {
    setMerging(false);
    setSelected([]);
  };

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="text-sm text-failed-fg">
          {error}
        </div>
      )}
      <div className="overflow-hidden rounded-md border border-line bg-surface">
        <div className="flex h-9 items-center justify-between gap-3 border-b border-line bg-subtle px-4">
          <span className="text-xs font-medium text-fg-muted">
            字段清单 {template.fields.length}
            {selected.length > 0 && ` · 已选 ${selected.length}`}
          </span>
          <div className="flex items-center gap-2">
            {selected.length >= 2 && editable && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => {
                  const name =
                    template.fields.find((f) => f.id === selected[0])?.name ??
                    "";
                  setMergeName(name);
                  setMerging(true);
                }}
              >
                合并所选
              </Button>
            )}
            {confirmed ? (
              <Button
                size="sm"
                disabled={busy || demo}
                unavailable={demo ? "演示模式仅供预览" : undefined}
                onClick={() =>
                  void act(
                    () => window.projects.reopenTemplate(projectId),
                    () => {},
                  )
                }
              >
                重新编辑
              </Button>
            ) : (
              <Button
                size="sm"
                variant="primary"
                disabled={busy || !editable || template.fields.length === 0}
                unavailable={demo ? "演示模式仅供预览" : undefined}
                onClick={() =>
                  void act(
                    () => window.projects.confirmTemplate(projectId),
                    () => {},
                  )
                }
              >
                确认字段清单
              </Button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          {Object.entries({
            chapters: "按章节",
            review: "待核对",
            sign: "签章",
            attachment: "附件",
            all: "全部字段",
          }).map(([id, label]) => (
            <Button
              key={id}
              size="sm"
              variant={filter === id ? "primary" : "ghost"}
              onClick={() => setFilter(id)}
            >
              {label}
            </Button>
          ))}
          <Select
            aria-label="按章节筛选"
            className="max-w-56"
            value={filter.startsWith("chapter:") ? filter : ""}
            onChange={(event) => setFilter(event.target.value || "chapters")}
          >
            <option value="">选择章节</option>
            {template.chapters.map((chapter, i) => (
              <option key={chapter.id} value={"chapter:" + chapter.id}>
                {i + 1}. {chapter.title}
              </option>
            ))}
          </Select>
        </div>
        {filter === "chapters" ? (
          <>
            <TemplateReview
              evidence={evidence}
              template={template}
              disabled={busy || !editable}
              onInspect={(id) => setFilter("chapter:" + id)}
              onNa={(title, fields, reason) => {
                setBatch(fields);
                setNaField(fields[0]);
                setNaReason(reason ?? title + "不适用于本项目");
              }}
            />
            <div className="overflow-hidden rounded-md border border-line bg-surface">
              <table className="w-full border-collapse text-sm">
                <thead className="bg-subtle text-xs text-fg-muted">
                  <tr className="h-8 border-b border-line text-left">
                    <th className="px-4 font-medium">章节</th>
                    <th className="w-32 px-2 font-medium">适用范围</th>
                    <th className="w-20 px-2 font-medium">字段</th>
                    <th className="w-20 px-4 text-right font-medium">效果</th>
                  </tr>
                </thead>
                <tbody>
                  {template.chapters.map((chapter) => (
                    <tr
                      key={chapter.id}
                      className="h-9 border-b border-line last:border-b-0"
                    >
                      <td className="px-4">
                        <button
                          className="block truncate text-accent-text hover:underline"
                          onClick={() => setFilter("chapter:" + chapter.id)}
                        >
                          {chapter.title}
                        </button>
                      </td>
                      <td className="px-2">
                        {chapter.fieldCount === 0 ? (
                          "仅原文"
                        ) : template.fields.some(
                            (f) =>
                              f.chapterId === chapter.id && f.status !== "na",
                          ) ? (
                          "已纳入"
                        ) : (
                          <>
                            不适用
                            {editable && (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busy}
                                onClick={() => {
                                  const fields = template.fields.filter(
                                    (f) => f.chapterId === chapter.id,
                                  );
                                  setBatch(fields);
                                  setNaField(fields[0]);
                                }}
                              >
                                恢复本节
                              </Button>
                            )}
                          </>
                        )}
                      </td>
                      <td className="px-2 text-xs text-fg-subtle tabular-nums">
                        {chapter.fieldCount}
                      </td>
                      <td className="px-4 text-right">
                        <Button
                          size="sm"
                          icon={Eye}
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            setError("");
                            try {
                              setPreview(
                                await window.projects.previewTemplateChapter(
                                  projectId,
                                  chapter.id,
                                ),
                              );
                            } catch (cause) {
                              setError(
                                cause instanceof Error
                                  ? cause.message
                                  : "预览失败，请重试。",
                              );
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          预览
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : template.fields.length === 0 ? (
          <p className="px-4 py-6 text-sm text-fg-subtle">
            底稿里没有认出待填字段。换一份含「标签：」空位或表格空单元格的底稿，或重新扫描字段。
          </p>
        ) : !visible.length ? (
          <p className="p-4 text-sm text-fg-muted">当前范围没有对应位置。</p>
        ) : (
          <table className="w-full border-collapse text-sm">
            <thead className="text-xs text-fg-muted">
              <tr className="h-8 border-b border-line text-left">
                <th className="w-10 px-4 font-medium" />
                <th className="px-2 font-medium">字段</th>
                <th className="w-20 px-2 font-medium">类型</th>
                <th className="w-24 px-2 font-medium">谁填</th>
                <th className="w-16 px-2 font-medium">必填</th>
                <th className="w-20 px-2 font-medium">状态</th>
                <th className="px-2 font-medium">原句 / 填写说明</th>
                <th className="w-44 px-4 text-right font-medium">核对</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((field) => (
                <FieldRow
                  key={field.id}
                  field={field}
                  chapters={template.chapters}
                  editable={editable}
                  busy={busy}
                  checked={selected.includes(field.id)}
                  onCheck={(checked) =>
                    setSelected((current) =>
                      checked
                        ? [...current, field.id]
                        : current.filter((id) => id !== field.id),
                    )
                  }
                  onEdit={() => openEdit(field)}
                  onNa={() => {
                    setBatch([]);
                    setNaField(field);
                    setNaReason("");
                  }}
                  onSplit={() => {
                    setSplitting(field);
                    setParts("");
                  }}
                />
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Dialog
        open={Boolean(editing)}
        onOpenChange={(open) => !open && closeEdit()}
        title="核对字段定义"
        description="请对照原句核对填写要求，保存后更新清单。"
        footer={
          <>
            <Button disabled={busy} onClick={closeEdit}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={busy || !editing}
              onClick={() => {
                if (!editing) return;
                void act(
                  () =>
                    window.projects.updateTemplateField(
                      projectId,
                      editing.id,
                      editForm,
                    ),
                  closeEdit,
                );
              }}
            >
              保存
            </Button>
          </>
        }
      >
        {editing && (
          <EditForm
            field={editing}
            chapters={template.chapters}
            value={editForm}
            onChange={setEditForm}
          />
        )}
      </Dialog>

      <Dialog
        open={merging}
        onOpenChange={(open) => !open && closeMerge()}
        title="合并同义字段"
        description="保留每个填写位置，共用首个所选位置的值，覆盖其他所选位置的旧值。"
        footer={
          <>
            <Button disabled={busy} onClick={closeMerge}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={busy || !mergeName.trim()}
              onClick={() =>
                void act(
                  () =>
                    window.projects.mergeTemplateFields(
                      projectId,
                      selected,
                      mergeName,
                    ),
                  closeMerge,
                )
              }
            >
              合并
            </Button>
          </>
        }
      >
        <Field label="合并后的字段名">
          <Input
            aria-label="合并后的字段名"
            value={mergeName}
            onChange={(event) => setMergeName(event.target.value)}
          />
        </Field>
      </Dialog>

      <Dialog
        open={Boolean(splitting)}
        onOpenChange={(open) => !open && setSplitting(null)}
        title="拆分字段"
        description={
          splitting?.sharedGroupKey
            ? "分别为当前位置和其余位置命名，今后独立填写。"
            : "将一个字段拆为多个不同含义的字段。"
        }
        footer={
          <>
            <Button disabled={busy} onClick={() => setSplitting(null)}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={busy || partNames(parts).length < 2}
              onClick={() => {
                if (!splitting) return;
                const names = partNames(parts);
                void act(
                  () =>
                    window.projects.splitTemplateField(
                      projectId,
                      splitting.id,
                      names,
                    ),
                  () => setSplitting(null),
                );
              }}
            >
              拆分
            </Button>
          </>
        }
      >
        <Field
          label="拆分后的字段名"
          hint={
            splitting?.sharedGroupKey
              ? "用逗号分隔两个名称。"
              : "用逗号或换行分隔，2 到 8 个。"
          }
        >
          <textarea
            aria-label="拆分后的字段名"
            className="h-20 w-full rounded-md border border-line-strong bg-surface px-2.5 py-2 text-base text-fg selectable"
            value={parts}
            onChange={(event) => setParts(event.target.value)}
          />
        </Field>
      </Dialog>

      <Dialog
        open={Boolean(naField)}
        onOpenChange={(open) => !open && setNaField(null)}
        title="标记不适用"
        description={
          batch.length && naField?.status === "na"
            ? "恢复本节 " + batch.length + " 个位置，原值需重新回填。"
            : batch.length
              ? "本节 " +
                batch.length +
                " 处将清除已有值并标记不适用，导出时保留说明。"
              : "不适用的字段不计入缺项，导出时保留说明。"
        }
        footer={
          <>
            <Button disabled={busy} onClick={() => setNaField(null)}>
              取消
            </Button>
            {naField?.status === "na" ? (
              <Button
                variant="primary"
                disabled={busy}
                onClick={() =>
                  void act(
                    () =>
                      window.projects.setTemplateFieldNa(
                        projectId,
                        batch.length ? batch.map((f) => f.id) : naField.id,
                        null,
                      ),
                    () => setNaField(null),
                  )
                }
              >
                撤销不适用
              </Button>
            ) : (
              <Button
                variant="primary"
                disabled={busy || !naReason.trim()}
                onClick={() => {
                  if (!naField) return;
                  void act(
                    () =>
                      window.projects.setTemplateFieldNa(
                        projectId,
                        batch.length ? batch.map((f) => f.id) : naField.id,
                        naReason,
                      ),
                    () => setNaField(null),
                  );
                }}
              >
                标记不适用
              </Button>
            )}
          </>
        }
      >
        {naField?.status === "na" ? (
          <p className="text-sm">当前理由：{naField.naReason ?? "未说明"}</p>
        ) : (
          <Field label="不适用的理由">
            <Input
              aria-label="不适用的理由"
              value={naReason}
              onChange={(event) => setNaReason(event.target.value)}
            />
          </Field>
        )}
      </Dialog>

      <Dialog
        open={Boolean(preview)}
        onOpenChange={(open) => !open && setPreview(null)}
        title="章节效果预览"
        description="显示每个字段导出后的样子；这里只给占位与处理状态，不伪造值。"
        wide
        footer={<Button onClick={() => setPreview(null)}>关闭</Button>}
      >
        {preview?.status === "ready" ? (
          <div className="space-y-2">
            <p className="text-sm font-medium">{preview.title}</p>
            {preview.lines.length === 0 ? (
              <p className="text-sm text-fg-subtle">这一章没有字段。</p>
            ) : (
              preview.lines.map((line) => (
                <div
                  key={line.fieldId}
                  className="rounded-md border border-line bg-subtle px-3 py-2 text-sm"
                >
                  <span className="selectable">{line.text}</span>
                </div>
              ))
            )}
          </div>
        ) : (
          <p className="text-sm text-fg-subtle">当前章节没有可预览的内容。</p>
        )}
      </Dialog>
    </div>
  );
}

function partNames(input: string): string[] {
  return input
    .split(/[,，\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

type RowProps = {
  field: TemplateField;
  chapters: TemplateSummary["chapters"];
  editable: boolean;
  busy: boolean;
  checked: boolean;
  onCheck: (checked: boolean) => void;
  onEdit: () => void;
  onNa: () => void;
  onSplit: () => void;
};

function FieldRow({
  field,
  editable,
  busy,
  checked,
  onCheck,
  onEdit,
  onNa,
  onSplit,
}: RowProps) {
  return (
    <tr className="h-9 border-b border-line last:border-b-0">
      <td className="px-4">
        <input
          type="checkbox"
          aria-label={`选择 ${field.name}`}
          checked={checked}
          disabled={!editable}
          onChange={(event) => onCheck(event.target.checked)}
        />
      </td>
      <td className="px-2">
        <span className="flex items-center gap-2">
          <span className="truncate text-fg">{field.name}</span>
          {field.sharedGroupKey && <Badge outline>共用值</Badge>}
          {field.signature && <Badge outline>签章位</Badge>}
        </span>
      </td>
      <td className="px-2 text-xs text-fg-subtle">
        {KIND.find((item) => item.value === field.kind)?.label}
      </td>
      <td className="px-2 text-xs text-fg-subtle">
        {FILL_BY.find((item) => item.value === field.fillBy)?.label}
      </td>
      <td className="px-2 text-xs text-fg-subtle">
        {field.required ? "是" : "否"}
      </td>
      <td className="px-2 text-xs text-fg-subtle">
        {STATUS_LABEL[field.status]}
      </td>
      <td className="max-w-0 truncate px-2 text-xs text-fg-subtle">
        {field.instruction ?? field.context}
      </td>
      <td className="px-4 text-right">
        <div className="flex justify-end gap-1">
          <Button
            size="sm"
            icon={Pencil}
            disabled={busy || !editable}
            onClick={onEdit}
          >
            改
          </Button>
          <Button
            size="sm"
            icon={Split}
            disabled={busy || !editable}
            onClick={onSplit}
          >
            拆分
          </Button>
          <Button
            size="sm"
            icon={Scissors}
            disabled={busy || !editable}
            onClick={onNa}
          >
            {field.status === "na" ? "恢复" : "不适用"}
          </Button>
        </div>
      </td>
    </tr>
  );
}

type EditFormProps = {
  field: TemplateField;
  chapters: TemplateSummary["chapters"];
  value: TemplateFieldPatch;
  onChange: (patch: TemplateFieldPatch) => void;
};

function EditForm({ field, chapters, value, onChange }: EditFormProps) {
  const set = <K extends keyof TemplateFieldPatch>(
    key: K,
    next: TemplateFieldPatch[K],
  ) => onChange({ ...value, [key]: next });
  return (
    <div className="space-y-3">
      <Field label="字段名称">
        <Input
          aria-label="字段名称"
          value={value.name ?? ""}
          onChange={(event) => set("name", event.target.value)}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="填写方式">
          <Select
            aria-label="填写方式"
            value={value.fillBy ?? "ai"}
            onChange={(event) =>
              set("fillBy", event.target.value as TemplateFillBy)
            }
          >
            {FILL_BY.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="字段类型">
          <Select
            aria-label="字段类型"
            value={value.kind ?? "text"}
            onChange={(event) =>
              set("kind", event.target.value as TemplateFieldKind)
            }
          >
            {KIND.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="归属章节">
          <Select
            aria-label="归属章节"
            value={value.chapterId ?? ""}
            onChange={(event) => set("chapterId", event.target.value)}
          >
            {chapters.map((chapter) => (
              <option key={chapter.id} value={chapter.id}>
                {chapter.title}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="填写说明">
          <Input
            aria-label="填写说明"
            value={value.instruction ?? ""}
            onChange={(event) => set("instruction", event.target.value)}
          />
        </Field>
      </div>
      <div className="flex gap-6 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={value.required ?? false}
            onChange={(event) => set("required", event.target.checked)}
          />
          必填
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={value.signature ?? false}
            onChange={(event) => set("signature", event.target.checked)}
          />
          签章位（自动按人工填写）
        </label>
      </div>
      <p className="text-xs text-fg-subtle">原句：{field.context ?? "—"}</p>
    </div>
  );
}
