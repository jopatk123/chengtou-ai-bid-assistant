import { useState } from "react";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import type { ProjectSummary } from "../../queries/viewModels";

type OpenFolderConflictDialogProps = {
  folder: string;
  name: string;
  onOpenChange: (open: boolean) => void;
  onOpened: (project: ProjectSummary) => Promise<unknown>;
};

export function OpenFolderConflictDialog({
  folder,
  name,
  onOpenChange,
  onOpened,
}: OpenFolderConflictDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function openAsCopy() {
    setBusy(true);
    setError("");
    try {
      const project = await window.projects.openProjectFolderAsCopy(folder);
      await onOpened(project);
    } catch {
      setError("未能作为副本打开，请确认该文件夹可以写入后重试。");
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!busy) onOpenChange(open);
      }}
      title="项目编号重复"
      description="所选文件夹里的项目编号与已有项目相同，可能是手工复制的副本。"
      footer={
        <>
          <Button disabled={busy} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => void openAsCopy()}
          >
            作为副本打开
          </Button>
        </>
      }
    >
      {error && <p role="alert">{error}</p>}
      <p className="text-sm text-fg-muted">
        作为副本打开会给「{name}
        」分配新的项目编号并记住这个文件夹的位置，原项目不受影响。
      </p>
    </Dialog>
  );
}
