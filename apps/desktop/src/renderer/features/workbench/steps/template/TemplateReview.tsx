import type { TemplateField, TemplateSummary } from "@chengtou/contracts";
import { Button } from "../../../../components/Button";

export function needsReview(field: TemplateField) {
  return (
    field.status !== "na" &&
    (field.status === "stale" ||
      field.status === "unresolved" ||
      field.name.startsWith("待识别·") ||
      (!field.signature && field.fillBy === "manual"))
  );
}

type Props = {
  template: TemplateSummary;
  disabled: boolean;
  onInspect: (chapterId: string) => void;
  onNa: (title: string, fields: TemplateField[]) => void;
};

export function TemplateReview({ template, disabled, onInspect, onNa }: Props) {
  const items = template.chapters
    .map((chapter) => {
      const fields = template.fields.filter((f) => f.chapterId === chapter.id);
      const active = fields.filter((f) => f.status !== "na");
      const questions = active.filter(needsReview);
      const optional = /若有|如有|如适用|联合体协议|分包意向/.test(
        chapter.title,
      );
      return { chapter, fields, active, questions, optional };
    })
    .filter(
      (item) => item.active.length && (item.questions.length || item.optional),
    );
  if (!items.length)
    return (
      <p className="rounded-md border border-line bg-surface p-4 text-sm text-fg-muted">
        暂未发现需单独判断的填写位置。请核对下方章节及签章、附件范围。
      </p>
    );
  return (
    <section className="rounded-md border border-line bg-surface">
      <h3 className="border-b border-line px-4 py-3 text-sm font-medium">
        建议核对 · {items.length} 个章节
      </h3>
      {items.map(({ chapter, active, questions, optional }) => (
        <div
          key={chapter.id}
          className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-0"
        >
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{chapter.title}</p>
            <p className="mt-1 text-xs text-fg-subtle">
              {optional ? "请确认本项目是否需要本节材料。" : ""}
              {questions.length > 0 &&
                `需核对 ${questions.length} 处 · ${questions[0].instruction || questions[0].context || questions[0].name}`}
            </p>
          </div>
          {optional && template.status !== "confirmed" && (
            <Button
              size="sm"
              disabled={disabled}
              onClick={() => onNa(chapter.title, active)}
            >
              本节不适用
            </Button>
          )}
          <Button size="sm" onClick={() => onInspect(chapter.id)}>
            查看本节
          </Button>
        </div>
      ))}
    </section>
  );
}
