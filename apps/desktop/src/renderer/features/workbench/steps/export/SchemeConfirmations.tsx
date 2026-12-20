import { useState } from "react";
import type { FinalChange } from "@chengtou/contracts";
import { Button } from "../../../../components/Button";

export function SchemeConfirmations({
  items,
  busy,
  submit,
}: {
  items: FinalChange[];
  busy: boolean;
  submit: (selected: FinalChange[]) => void;
}) {
  const [checked, setChecked] = useState<number[]>([]);
  if (!items.length) return null;
  return (
    <details className="space-y-2">
      <summary className="cursor-pointer font-medium">
        批量复核补写方案（{items.length} 处）
      </summary>
      <p>请逐项核对。确认只会移除所选方案的补写标记，保留其他待办。</p>
      {items.map((c, i) => (
        <label key={i} className="block border-t border-line pt-2">
          <input
            type="checkbox"
            checked={checked.includes(i)}
            disabled={busy}
            onChange={() =>
              setChecked((old) =>
                old.includes(i) ? old.filter((n) => n !== i) : [...old, i],
              )
            }
          />{" "}
          {c.title} · 第 {c.line + 1} 行
          <span className="block">{c.before}</span>
        </label>
      ))}
      <Button
        disabled={busy || !checked.length}
        onClick={() => submit(checked.map((i) => items[i]))}
      >
        确认已核对的 {checked.length} 处方案
      </Button>
    </details>
  );
}
