import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import type { RangePreview } from "@chengtou/contracts";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";

export function ConfirmRange({
  projectId,
  completed,
  unavailable,
  refresh,
}: {
  projectId: string;
  completed: boolean;
  unavailable?: string;
  refresh: () => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<RangePreview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function review() {
    setBusy(true);
    setOpen(true);
    setError("");
    setPreview(undefined);
    try {
      setPreview(await window.projects.previewRange(projectId));
    } catch {
      setError("无法读取当前工作副本，请核对源文件及所选标段。");
    } finally {
      setBusy(false);
    }
  }
  async function confirm() {
    if (!preview) return;
    setBusy(true);
    try {
      await window.projects.confirmRange(projectId, preview.token);
      await refresh();
      setOpen(false);
    } catch {
      setError("范围未能锁定，请关闭后重新核对当前工作副本。");
      await refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        variant="primary"
        icon={CheckCircle2}
        unavailable={unavailable}
        disabled={busy}
        onClick={review}
      >
        {completed ? "查看已锁定范围" : "确认投标范围"}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
        title="核对投标范围"
        description={
          preview?.version
            ? `已锁定版本 V${preview.version}`
            : "按标题层级纳入所选标段和公共条款。未识别到标段标题的文件会整份纳入，请逐份核对。"
        }
        footer={
          <>
            <Button disabled={busy} onClick={() => setOpen(false)}>
              关闭
            </Button>
            {preview && !preview.version && (
              <Button
                variant="primary"
                disabled={busy || Boolean(error) || preview.pendingAddenda > 0}
                onClick={confirm}
              >
                锁定范围并完成导入
              </Button>
            )}
          </>
        }
      >
        {error && <p role="alert">{error}</p>}
        {busy && !preview && <p role="status">正在读取工作副本…</p>}
        {preview && preview.pendingAddenda > 0 && (
          <p role="alert">
            还有 {preview.pendingAddenda}{" "}
            条补遗条款待确认，确认后工作副本才会按决议生成。
          </p>
        )}
        {preview && (
          <div className="space-y-4">
            <h3 className="font-semibold">{preview.copy.name}</h3>
            {preview.copy.files.map((file) => (
              <section key={file.id}>
                <h4 className="font-medium">
                  {file.name} · 第 {file.generation} 代 · 纳入{" "}
                  {file.blocks.length} 块
                </h4>
                <ul className="divide-y divide-line">
                  {file.blocks.map((block) => (
                    <li key={block.ordinal} className="py-2">
                      <span className="text-xs text-fg-muted">
                        块 {block.ordinal}
                      </span>
                      <p className="whitespace-pre-wrap text-sm">
                        {block.text}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </Dialog>
    </>
  );
}
