import { useId, useState } from "react";
import { PencilLine } from "lucide-react";
import {
  validScorePoints,
  type AnalysisFieldEdit,
  type SourcedPassage,
} from "@chengtou/contracts";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";

export function AnalysisFieldEditor({
  title,
  result,
  busy,
  save,
}: {
  title: string;
  result: { version: number; scopeVersion: number } & (
    | {
        fields: {
          label: string;
          value: string;
          source: { label: string };
          points?: boolean;
        }[];
      }
    | { clauses: SourcedPassage[] }
  );
  busy: boolean;
  save: (edit: AnalysisFieldEdit) => Promise<boolean>;
}) {
  const inputId = useId();
  const [values, setValues] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const passages = "clauses" in result;
  const fields =
    "fields" in result
      ? result.fields
      : result.clauses.map((clause, index) => ({
          points: false,
          value: clause.text,
          source: clause.source,
          label: `第 ${index + 1} 段`,
        }));
  const changed = values?.some(
    (value, index) => (passages ? value : value.trim()) !== fields[index].value,
  );
  const invalidPoints = values?.some(
    (value, index) => fields[index].points && !validScorePoints(value),
  );
  async function submit() {
    if (!values) return;
    if (
      await save({
        scopeVersion: result.scopeVersion,
        resultVersion: result.version,
        values,
      })
    )
      setValues(null);
    else setError("保存未完成，请关闭后核对最新结果。");
  }
  return (
    <>
      <Button
        size="sm"
        icon={PencilLine}
        disabled={busy}
        onClick={() => {
          setValues(fields.map((field) => field.value));
          setError("");
        }}
      >
        编辑
      </Button>
      <Dialog
        open={values !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setValues(null);
        }}
        title={`编辑${title}`}
        description="保存后，仍可通过每项出处核对招标原文。"
        footer={
          <>
            <Button disabled={busy} onClick={() => setValues(null)}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={
                busy ||
                !changed ||
                invalidPoints ||
                values?.some((value) => !value.trim())
              }
              onClick={submit}
            >
              保存修改
            </Button>
          </>
        }
      >
        <div className="grid gap-3">
          {values &&
            fields.map((field, index) => (
              <div key={index}>
                <label
                  htmlFor={`${inputId}-${index}`}
                  className="block text-sm"
                >
                  {field.label}
                </label>
                <textarea
                  id={`${inputId}-${index}`}
                  rows={passages ? 4 : 2}
                  className="mt-1 block w-full rounded-md border border-line p-2"
                  value={values[index]}
                  onChange={(event) =>
                    setValues(
                      values.map((v, i) =>
                        i === index ? event.target.value : v,
                      ),
                    )
                  }
                />
                <span className="text-xs text-fg-subtle">
                  {field.source.label}
                </span>
              </div>
            ))}
        </div>
        {invalidPoints && (
          <p role="alert">评分分值须为大于零的数，可填写小数。</p>
        )}
        {error && <p role="alert">{error}</p>}
      </Dialog>
    </>
  );
}
