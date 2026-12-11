import { useState } from "react";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { Field, Input } from "../../components/Input";
import type { ProjectSummary } from "../../queries/viewModels";

type RenameProjectDialogProps = {
  project: ProjectSummary;
  onOpenChange: (open: boolean) => void;
  onRenamed: () => Promise<unknown>;
};

export function RenameProjectDialog({
  project,
  onOpenChange,
  onRenamed,
}: RenameProjectDialogProps) {
  const [name, setName] = useState(project.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function rename() {
    setBusy(true);
    setError("");
    try {
      await window.projects.rename(project.id, name.trim());
      await onRenamed();
    } catch {
      setError("未能保存项目名称，请确认项目文件夹仍在原处后重试。");
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!busy) onOpenChange(open);
      }}
      title="重命名项目"
      description="只改项目名称，项目文件夹和编号保持不变。"
      footer={
        <>
          <Button disabled={busy} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            variant="primary"
            disabled={busy || !name.trim() || name.trim() === project.name}
            onClick={() => void rename()}
          >
            保存
          </Button>
        </>
      }
    >
      {error && <p role="alert">{error}</p>}
      <Field label="项目名称">
        <Input
          aria-label="项目名称"
          value={name}
          disabled={busy}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
    </Dialog>
  );
}
