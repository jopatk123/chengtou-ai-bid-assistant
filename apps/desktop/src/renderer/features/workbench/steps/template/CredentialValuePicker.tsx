import { useQuery } from "@tanstack/react-query";
import {
  credentialKind,
  credentialOptions,
  todayYmd,
} from "./credential-options";

type Props = {
  fieldName: string;
  disabled?: boolean;
  onPick: (value: string) => void;
};

/** 白名单文字字段打开时才读资信库，点选只预填，不改保存逻辑。 */
export function CredentialValuePicker({ fieldName, disabled, onPick }: Props) {
  const kind = credentialKind(fieldName);
  const certificates = useQuery({
    queryKey: ["library", "certificates"],
    queryFn: () => window.library.listCertificates(),
    enabled: kind?.source === "certificate",
    retry: false,
    refetchOnMount: "always",
  });
  const performances = useQuery({
    queryKey: ["library", "performances"],
    queryFn: () => window.library.listPerformances(),
    enabled: kind?.source === "performance",
    retry: false,
    refetchOnMount: "always",
  });
  if (!kind) return null;
  const query = kind.source === "certificate" ? certificates : performances;
  if (query.isError) return null;
  if (query.isLoading)
    return <p className="text-xs text-fg-muted">正在读取资信库…</p>;
  const options = credentialOptions(
    kind,
    kind.source === "certificate"
      ? { certificates: certificates.data }
      : { performances: performances.data },
    todayYmd(),
  );
  if (!options.length)
    return (
      <p className="text-xs text-fg-muted">资信库暂无可用值，可直接填写。</p>
    );
  return (
    <fieldset>
      <legend className="text-sm">从资信库选用</legend>
      <p className="mb-1 text-xs text-fg-muted">点选后填入上方，可再修改。</p>
      <div className="max-h-40 overflow-auto rounded-md border border-line">
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            disabled={disabled}
            className="block w-full border-b border-line px-2.5 py-1.5 text-left last:border-b-0 hover:bg-subtle disabled:opacity-45"
            onClick={() => onPick(option.value)}
          >
            <span className="block text-sm text-fg">{option.value}</span>
            <span className="block text-xs text-fg-muted">
              {option.caption
                ? `${option.source} · ${option.caption}`
                : option.source}
            </span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}
