import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";
import { Field, Input } from "../../../../components/Input";
import { CredentialValuePicker } from "./CredentialValuePicker";

export type BusinessEditableField = {
  id: string;
  name: string;
  allowCredential: boolean;
  clauseText?: string;
  value?: string;
};

type Props = {
  projectId: string;
  field: BusinessEditableField | null;
  linked?: string[];
  peers?: { id: string; title: string; value?: string }[];
  onClose: () => void;
  onSaved: () => Promise<unknown> | void;
};

/** 人工兜底改值：回填面板和审核面板共用同一个入口，值一律记为 `source=user`。 */
export function BusinessFieldValueDialog({
  projectId,
  field,
  peers = [],
  linked = [],
  onClose,
  onSaved,
}: Props) {
  const [selected, setSelected] = useState<string[]>([]);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [shown, setShown] = useState<BusinessEditableField | null>(null);
  // 切换字段时按当前值重置输入，避免把上一个字段的值带过去。
  if (field !== shown) {
    setShown(field);
    setSelected([]);
    const current = field?.value ?? "";
    setValue(
      field?.clauseText
        ? current.replace(/【待复核：(?:确认商务响应|确认承诺并签章)】$/u, "")
        : current,
    );
    setError("");
  }
  const override = useMutation({
    mutationFn: async ({ id, next }: { id: string; next: string }) => {
      for (const target of [
        id,
        ...selected.filter((key) => peers.some((p) => p.id === key)),
      ])
        await window.projects.setBusinessFieldValue(projectId, target, next);
    },
    onSettled: onSaved,
    onError: (cause) =>
      setError(cause instanceof Error ? cause.message : "保存失败，请重试。"),
    onSuccess: async () => {
      onClose();
    },
  });

  return (
    <Dialog
      open={Boolean(field)}
      onOpenChange={(open) => !open && onClose()}
      title="人工填入字段值"
      description={field ? `字段：${field.name}` : undefined}
      footer={
        <>
          <Button disabled={override.isPending} onClick={onClose}>
            取消
          </Button>
          <Button
            variant="primary"
            disabled={override.isPending || !value.trim()}
            onClick={() => {
              if (!field) return;
              override.mutate({ id: field.id, next: value });
            }}
          >
            保存
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        <Field label="字段值">
          {field?.clauseText ? (
            <>
              <p className="mb-2 selectable text-sm text-fg-muted">
                {field.clauseText}
              </p>
              <textarea
                aria-label="字段值"
                rows={6}
                className="w-full selectable rounded-md border border-line-strong bg-surface p-2"
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
              <p className="text-xs text-fg-muted">
                请核对原文和拟答复，保存即确认当前文字。签章仍需另行办理。
              </p>
            </>
          ) : (
            <Input
              aria-label="字段值"
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          )}
        </Field>
        {field?.allowCredential && (
          <CredentialValuePicker
            key={field.id}
            fieldName={field.name}
            disabled={override.isPending}
            onPick={setValue}
          />
        )}
        {linked.length > 0 && (
          <p className="text-xs text-fg-muted">
            模板共用字段，将同步更新 {linked.length} 处（{linked.join("、")}）
          </p>
        )}
        {peers.length > 0 && (
          <fieldset>
            <legend className="text-sm">
              同步到同名位置（请核对采购包及用途）
            </legend>
            {peers.map((p) => (
              <label
                key={p.id}
                className="flex items-center gap-2 py-1 text-xs"
              >
                <input
                  type="checkbox"
                  checked={selected.includes(p.id)}
                  disabled={override.isPending}
                  onChange={() =>
                    setSelected((ids) =>
                      ids.includes(p.id)
                        ? ids.filter((key) => key !== p.id)
                        : [...ids, p.id],
                    )
                  }
                />
                {p.title} · {p.value || "空白"}
              </label>
            ))}
          </fieldset>
        )}
        {error && (
          <div role="alert" className="text-sm text-failed-fg">
            {error}
          </div>
        )}
      </div>
    </Dialog>
  );
}
