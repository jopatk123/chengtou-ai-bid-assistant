import { useState } from "react";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { Field, Input } from "../../components/Input";
import type { ProjectSummary } from "../../queries/viewModels";

type CopyProjectDialogProps = {
  project: ProjectSummary;
  onOpenChange: (open: boolean) => void;
  onCopied: () => Promise<unknown>;
};

export function CopyProjectDialog({
  project,
  onOpenChange,
  onCopied,
}: CopyProjectDialogProps) {
  const [location, setLocation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function chooseLocation() {
    setError("");
    try {
      const chosen = await window.projects.chooseProjectLocation();
      if (chosen) setLocation(chosen);
    } catch {
      setError("无法选择保存位置，请重试。");
    }
  }

  async function copy() {
    setBusy(true);
    setError("");
    try {
      await window.projects.copy(project.id, location || undefined);
      await onCopied();
    } catch {
      setError("未能复制项目，请确认保存位置可写，且不在项目文件夹内部。");
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!busy) onOpenChange(open);
      }}
      title="复制项目"
      description="副本使用新的项目编号和独立文件夹，可以单独打开和修改。"
      footer={
        <>
          <Button disabled={busy} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void copy()}>
            复制项目
          </Button>
        </>
      }
    >
      {error && <p role="alert">{error}</p>}
      <p className="mb-4 text-sm text-fg-muted">
        副本名称为「{project.name} 副本」，原项目保持不变。
      </p>
      <Field label="保存位置" hint="默认保存在应用数据目录的 projects 下。">
        <div className="flex gap-2">
          <Input
            readOnly
            aria-label="保存位置"
            value={location || "应用数据目录 / projects"}
            className="text-fg-muted"
          />
          <Button disabled={busy} onClick={() => void chooseLocation()}>
            选择…
          </Button>
          {location && (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => setLocation("")}
            >
              恢复默认
            </Button>
          )}
        </div>
      </Field>
    </Dialog>
  );
}
