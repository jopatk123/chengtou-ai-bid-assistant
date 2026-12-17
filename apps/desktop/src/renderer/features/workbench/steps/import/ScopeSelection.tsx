import type { ScopeOptions } from "@chengtou/contracts";
import { Section } from "../../../../components/Panel";
import { SourceRef } from "../../SourceRef";

export function ScopeSelection({
  options,
  chosen,
  setChosen,
  disabled,
}: {
  options: ScopeOptions;
  chosen?: string;
  setChosen: (id: string) => void;
  disabled: boolean;
}) {
  const { candidates, ready } = options;
  if (!ready) return null;
  if (candidates.length < 2)
    return (
      <div className="flex flex-wrap items-center gap-3 px-1 text-sm">
        <strong>投标范围</strong>
        {candidates.length ? (
          <>
            {candidates[0].name} <SourceRef target={candidates[0].source} />
          </>
        ) : (
          "整份文件（未识别到编号标段）"
        )}
      </div>
    );
  return (
    <Section title="请选择本次投标的标段">
      <fieldset className="space-y-2" disabled={disabled}>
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
      </fieldset>
    </Section>
  );
}
