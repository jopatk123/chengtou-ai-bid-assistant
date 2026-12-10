import type {
  AdoptedSectionDraft,
  SectionBodyEditRequest,
} from "@chengtou/contracts";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";

export function SectionBodyEditor({
  initial,
  outdated,
  save,
  refresh,
  close,
}: {
  initial: AdoptedSectionDraft["body"];
  outdated: boolean;
  save: (request: SectionBodyEditRequest) => Promise<void>;
  refresh: () => Promise<unknown>;
  close: () => void;
}) {
  const original = initial.paragraphs.join("\n\n");
  const [text, setText] = useState(original);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const mutation = useMutation({
    mutationFn: save,
    onSuccess: async () => {
      await refresh();
      close();
    },
    onError: () => {
      void refresh();
    },
  });
  const paragraphs = text
    .split(/\n[^\S\n]*\n(?:[^\S\n]*\n)*/)
    .map((part) => part.trim())
    .filter(Boolean);
  const length = paragraphs.reduce((sum, part) => sum + part.length, 0);
  const valid =
    paragraphs.length > 0 && paragraphs.length <= 100 && length <= 50000;
  const dirty = text !== original;
  const changed =
    dirty && JSON.stringify(paragraphs) !== JSON.stringify(initial.paragraphs);
  function requestClose() {
    if (mutation.isPending) return;
    if (dirty) setConfirmDiscard(true);
    else close();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
      title="编辑已采用正文"
      description="空行分段，段内换行会保留。保存后保留原草稿和之前的导出文件。"
      footer={
        confirmDiscard ? (
          <>
            <Button onClick={() => setConfirmDiscard(false)}>继续编辑</Button>
            <Button onClick={close}>放弃修改</Button>
          </>
        ) : (
          <>
            <Button onClick={requestClose} disabled={mutation.isPending}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={!changed || !valid || outdated || mutation.isPending}
              onClick={() =>
                mutation.mutate({ expectedBodyId: initial.id, paragraphs })
              }
            >
              {mutation.isPending ? "正在保存…" : "保存正文"}
            </Button>
          </>
        )
      }
    >
      <label className="block space-y-2 text-sm">
        <span>章节正文</span>
        <textarea
          rows={9}
          className="w-full resize-y rounded-md border border-line-strong bg-surface p-3 leading-relaxed text-fg"
          value={text}
          readOnly={mutation.isPending}
          aria-invalid={dirty && !valid}
          aria-describedby="section-body-editor-count"
          onChange={(event) => {
            setText(event.currentTarget.value);
            setConfirmDiscard(false);
            mutation.reset();
          }}
        />
      </label>
      <p id="section-body-editor-count" className="mt-1 text-xs text-fg-muted">
        {paragraphs.length} / 100 段 · {length.toLocaleString()} / 50,000 字符
      </p>
      {dirty && !valid && (
        <p role="alert" className="mt-2 text-stale-fg">
          请输入 1 至 100 段正文，总计不超过 50,000 个字符。
        </p>
      )}
      {outdated ? (
        <p role="alert" className="mt-2 text-stale-fg">
          正文或依据版本已变化。请先复制需要保留的文字，再退出并核对当前正文。
        </p>
      ) : mutation.isError ? (
        <p role="alert" className="mt-2 text-stale-fg">
          未能保存，输入内容仍在。请核对正文并重试。
        </p>
      ) : null}
      {confirmDiscard && (
        <p role="status" className="mt-2 text-stale-fg">
          有未保存的修改。要放弃这些内容，还是继续编辑？
        </p>
      )}
    </Dialog>
  );
}
