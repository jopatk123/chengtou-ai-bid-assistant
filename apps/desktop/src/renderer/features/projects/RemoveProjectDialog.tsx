import { useState } from "react";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import type { ProjectSummary } from "../../queries/viewModels";

type RemoveProjectDialogProps = {
  project: ProjectSummary;
  onOpenChange: (open: boolean) => void;
  onRemoved: () => Promise<unknown>;
};

export function RemoveProjectDialog({
  project,
  onOpenChange,
  onRemoved,
}: RemoveProjectDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await window.projects.remove(project.id, true);
      await onRemoved();
    } catch {
      setError(
        "未能移入回收站，请确认项目文件夹可以移动，且回收站中没有同名项目。",
      );
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!busy) onOpenChange(open);
      }}
      title="移入回收站"
      description="项目文件夹会整体移到应用数据目录的回收站，不会永久删除，也不会标成已归档。"
      footer={
        <>
          <Button disabled={busy} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => void remove()}
          >
            移入回收站
          </Button>
        </>
      }
    >
      {error && <p role="alert">{error}</p>}
      <p className="text-sm text-fg-muted">
        项目「{project.name}
        」将从列表中消失。把文件夹移回项目目录后可以重新打开。
      </p>
    </Dialog>
  );
}
