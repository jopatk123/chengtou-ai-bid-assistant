import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";
import { Field, Input } from "../../../../components/Input";

export type BusinessEditableField = {
  id: string;
  name: string;
  value?: string;
};

type Props = {
  projectId: string;
  field: BusinessEditableField | null;
  onClose: () => void;
  onSaved: () => Promise<unknown> | void;
};

/** 人工兜底改值：回填面板和审核面板共用同一个入口，值一律记为 `source=user`。 */
export function BusinessFieldValueDialog({
  projectId,
  field,
  onClose,
  onSaved,
}: Props) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [shown, setShown] = useState<BusinessEditableField | null>(null);
  // 切换字段时按当前值重置输入，避免把上一个字段的值带过去。
  if (field !== shown) {
    setShown(field);
    setValue(field?.value ?? "");
    setError("");
  }
  const override = useMutation({
    mutationFn: ({ id, next }: { id: string; next: string }) =>
      window.projects.setBusinessFieldValue(projectId, id, next),
    onError: (cause) =>
      setError(cause instanceof Error ? cause.message : "保存失败，请重试。"),
    onSuccess: async () => {
      onClose();
      await onSaved();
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
          <Input
            aria-label="字段值"
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        </Field>
        {error && (
          <div role="alert" className="text-sm text-failed-fg">
            {error}
          </div>
        )}
      </div>
    </Dialog>
  );
}
