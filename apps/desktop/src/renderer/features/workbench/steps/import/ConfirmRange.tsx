import { useQuery } from "@tanstack/react-query";
import { textModelSettingsKey } from "../../../../queries/textModel";
import { useNavigation } from "../../../../stores/navigation";
import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import type { RangePreview } from "@chengtou/contracts";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";

export function ConfirmRange({
  projectId,
  choice,
  revision,
  busy,
  setBusy,
  completed,
  unavailable,
  refresh,
}: {
  projectId: string;
  choice?: string;
  revision?: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  completed: boolean;
  unavailable?: string;
  refresh: () => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<RangePreview>();

  const [error, setError] = useState("");
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
  });
  const config =
    !completed && settings.data?.status === "ready" ? settings.data : undefined;
  async function proceed(modelRevision?: string) {
    if (!choice || !revision || busy) return;
    setBusy(true);
    setError("");
    try {
      await window.projects.confirmScope(projectId, revision, choice);
      const draft = await window.projects.previewRange(projectId);
      if (
        draft.copy.revision !== revision ||
        draft.copy.scopeId !== choice ||
        draft.pendingAddenda
      )
        throw new Error();
      const scope =
        draft.version ??
        (await window.projects.confirmRange(projectId, draft.token));
      await refresh();
      const { route, navigate } = useNavigation.getState();
      if (
        route.name === "workbench" &&
        route.projectId === projectId &&
        (!route.step || route.step === "import")
      )
        navigate(
          { name: "workbench", projectId, step: "analysis" },
          completed ? undefined : { scope, revision: modelRevision },
        );
    } catch {
      setError("未能确认范围，请核对文件、标段及补遗后重试。");
      await refresh();
    } finally {
      setBusy(false);
    }
  }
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
  return (
    <>
      {error && !open && (
        <span role="alert" className="text-xs text-failed-fg">
          {error}
        </span>
      )}
      {completed && (
        <Button disabled={busy} onClick={review}>
          查看已锁定范围
        </Button>
      )}
      {config && (
        <>
          <span
            className="max-w-44 break-all text-xs text-fg-muted"
            title={config.model.baseUrl}
          >
            将锁定范围的正文和表格发送至 {config.model.model}
          </span>
          <Button
            disabled={busy}
            unavailable={unavailable}
            onClick={() => proceed()}
          >
            仅本地解析
          </Button>
        </>
      )}
      <Button
        variant="primary"
        icon={CheckCircle2}
        unavailable={unavailable}
        disabled={busy}
        onClick={() => proceed(config?.revision)}
      >
        {completed
          ? "进入招标解析"
          : config
            ? "确认并开始智能解析"
            : "确认并开始本地解析"}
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
