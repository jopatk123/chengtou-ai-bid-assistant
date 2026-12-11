import type { LibrarySensitive } from "@chengtou/contracts";
import { Button } from "../../components/Button";
import { Input } from "../../components/Input";

export type SensitiveDraft = { value: string; clear: boolean };

/**
 * 敏感字段编辑：勾选清除的传 `null`，填了值的替换，留空的省略以保留原值。
 * 界面只拿到脱敏值，原值只在主进程本机资料库里。
 */
export function SensitiveField({
  id,
  label,
  current,
  draft,
  onChange,
}: {
  id: string;
  label: string;
  current: LibrarySensitive | null;
  draft: SensitiveDraft;
  onChange: (next: SensitiveDraft) => void;
}) {
  return (
    <div role="group" aria-labelledby={`${id}-label`} className="space-y-1.5">
      <label
        id={`${id}-label`}
        htmlFor={id}
        className="block text-sm font-medium text-fg"
      >
        {label}
      </label>
      <div className="flex gap-2">
        <Input
          id={id}
          value={draft.clear ? "" : draft.value}
          disabled={draft.clear}
          placeholder={
            draft.clear
              ? "保存后清除"
              : current
                ? `当前 ${current.masked}，留空不修改`
                : "未填写"
          }
          onChange={(event) =>
            onChange({ ...draft, value: event.currentTarget.value })
          }
        />
        <Button
          size="sm"
          aria-pressed={draft.clear}
          onClick={() => onChange({ value: "", clear: !draft.clear })}
        >
          {draft.clear ? "撤销清除" : "清除"}
        </Button>
      </div>
    </div>
  );
}

/** 草稿转请求：清除的传 `null`，填了值的替换，其余省略。 */
export function sensitiveRequestValue(draft: SensitiveDraft) {
  if (draft.clear) return null;
  return draft.value.trim() ? draft.value : undefined;
}
