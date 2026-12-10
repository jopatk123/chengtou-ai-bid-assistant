import { useId, useState } from "react";
import type { ManualConclusion } from "@chengtou/contracts";
import { Button } from "../../../../components/Button";

export function ManualConclusionForm({
  initial,
  busy,
  save,
}: {
  initial?: ManualConclusion;
  busy: boolean;
  save: (value: ManualConclusion) => Promise<boolean>;
}) {
  const stateId = useId();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<ManualConclusion["state"]>(
    initial?.state ?? "not_mentioned",
  );
  const [reason, setReason] = useState(initial?.reason ?? "");
  if (!open)
    return (
      <Button
        size="sm"
        disabled={busy}
        onClick={() => {
          setReason(initial?.reason ?? "");
          setState(initial?.state ?? "not_mentioned");
          setOpen(true);
        }}
      >
        {initial ? "修改人工结论" : "填写人工结论"}
      </Button>
    );
  return (
    <form
      className="my-3 grid gap-2 text-sm"
      onSubmit={async (event) => {
        event.preventDefault();
        if (await save({ state, reason: reason.trim() })) setOpen(false);
      }}
    >
      <label htmlFor={stateId}>人工结论</label>
      <select
        id={stateId}
        value={state}
        onChange={(event) =>
          setState(event.target.value as ManualConclusion["state"])
        }
      >
        <option value="not_mentioned">未提及</option>
        <option value="not_applicable">不适用</option>
      </select>
      <label>
        核对依据
        <textarea
          className="block w-full rounded-md border border-line p-2"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="填写核对的章节、条款或不适用的原因"
        />
      </label>
      <div className="flex gap-2">
        <Button
          type="submit"
          disabled={busy || !reason.trim()}
          variant="primary"
        >
          确认并保存结论
        </Button>
        <Button disabled={busy} onClick={() => setOpen(false)}>
          取消
        </Button>
      </div>
    </form>
  );
}
