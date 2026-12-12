import { SINGLE_SCOPE_ID, type ScopeOptions } from "@chengtou/contracts";
import { useState } from "react";
import { Button } from "../../../../components/Button";
import { Section } from "../../../../components/Panel";
import { SourceRef } from "../../SourceRef";

export function ScopeSelection({
  options,
  projectId,
  refresh,
  disabled,
}: {
  options: ScopeOptions;
  projectId: string;
  refresh: () => Promise<unknown>;
  disabled: boolean;
}) {
  const { candidates, confirmedId, ready, revision, single } = options;
  const [chosen, setChosen] = useState(
    confirmedId ??
      (candidates.length === 1
        ? candidates[0].id
        : single
          ? SINGLE_SCOPE_ID
          : null),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function confirm() {
    if (!chosen) return;
    setSaving(true);
    setError("");
    try {
      await window.projects.confirmScope(projectId, revision, chosen);
    } catch {
      setError("标段选择未保存，请核对当前文件及候选后重试。");
    } finally {
      try {
        await refresh();
      } finally {
        setSaving(false);
      }
    }
  }
  return (
    <Section
      title="投标标段"
      description="候选来自原文中明确编号的标段标题。请核对出处，再确认本次投标的标段。"
    >
      {candidates.length > 0 ? (
        <fieldset className="space-y-2" disabled={disabled || saving}>
          <legend className="sr-only">选择投标标段</legend>
          {candidates.map((candidate) => (
            <div
              key={candidate.id}
              className="space-y-1 rounded-md border border-line px-3 py-2"
            >
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="radio"
                  name="bid-scope"
                  checked={chosen === candidate.id}
                  onChange={() => setChosen(candidate.id)}
                />
                {candidate.name}
              </label>
              <SourceRef target={candidate.source} />
            </div>
          ))}
          <Button
            onClick={confirm}
            disabled={!ready || !chosen || chosen === confirmedId}
          >
            {chosen && chosen === confirmedId ? "标段已确认" : "确认所选标段"}
          </Button>
        </fieldset>
      ) : ready ? (
        <div className="space-y-2">
          <p className="text-sm text-fg-muted">
            原文中没有编号标段标题，将按整份文件作为本次投标范围。
          </p>
          <Button
            onClick={confirm}
            disabled={disabled || saving || chosen === confirmedId}
          >
            {chosen === confirmedId ? "范围已确认" : "确认整份文件"}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-fg-muted">
          完成招标文件转换后可核对候选标段。
        </p>
      )}
      {candidates.length > 0 && !ready && (
        <p className="text-sm text-fg-muted">请先完成所有源文件的转换。</p>
      )}
      {error && <p role="alert">{error}</p>}
    </Section>
  );
}
