import { useMemo, useState } from "react";
import {
  FACT_SHEET_LIMITS as limits,
  previewFactImport,
  type ImportedFact,
} from "@chengtou/contracts";
import { Button } from "../../../../components/Button";

export function FactImport({
  existing,
  groups,
  disabled,
  onAdd,
}: {
  existing: readonly { label: string }[];
  groups: number;
  disabled: boolean;
  onAdd: (title: string, items: ImportedFact[]) => void;
}) {
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [excluded, setExcluded] = useState<number[]>([]);
  const preview = useMemo(
    () => file && previewFactImport(file.text, file.name, existing),
    [file, existing],
  );
  const selected =
    preview?.items.filter((x) => !excluded.includes(x.line)) ?? [];
  const over =
    groups >= limits.groups || existing.length + selected.length > limits.items;
  async function load(input: File) {
    setFile(null);
    setError("");
    setExcluded([]);
    setReading(true);
    try {
      if (input.size > 1024 * 1024) {
        setError("文件超过 1 MB，请拆分后导入。");
        return;
      }
      const text = new TextDecoder("utf-8", { fatal: true }).decode(
        await input.arrayBuffer(),
      );
      setFile({ name: input.name, text });
    } catch {
      setError("无法读取文件，请选择 UTF-8 编码的 Markdown 文件。");
    } finally {
      setReading(false);
    }
  }
  return (
    <details className="rounded-md border border-line p-3 text-sm">
      <summary className="cursor-pointer font-medium">批量导入公司资料</summary>
      <p className="my-2 text-fg-muted">
        支持 Markdown
        键值表、人员、业绩和证书登记表。只取指定列，忽略金额、占位图及评分列。加入草稿后须保存并确认，证书仍需核对原件。
      </p>
      <input
        type="file"
        aria-label="选择公司资料"
        accept=".md,.markdown"
        disabled={disabled || reading}
        onChange={(event) => {
          const input = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (input) void load(input);
        }}
      />
      {error && <p role="alert">{error}</p>}
      {file && preview && (
        <div className="mt-3 space-y-2">
          <p className="break-all">
            {file.name} · 可选 {preview.items.length} 项，跳过{" "}
            {preview.skipped.length} 项
          </p>
          {preview.simulated && (
            <p>已识别为模拟资料，取值将保留模拟和待复核标记。</p>
          )}
          {!preview.items.length && !preview.skipped.length && (
            <p role="alert">未找到可识别的公司资料表格，请检查表头与分隔行。</p>
          )}
          {!!preview.skipped.length && (
            <details>
              <summary className="cursor-pointer">查看跳过原因</summary>
              <ul className="max-h-32 overflow-auto">
                {preview.skipped.map((x) => (
                  <li key={x.line}>
                    第 {x.line} 行 · {x.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {!!preview.items.length && (
            <>
              <label className="flex gap-2">
                <input
                  type="checkbox"
                  checked={selected.length === preview.items.length}
                  onChange={(e) =>
                    setExcluded(
                      e.target.checked ? [] : preview.items.map((x) => x.line),
                    )
                  }
                />
                全选可导入项
              </label>
              <div className="max-h-64 space-y-2 overflow-auto rounded-md border border-line p-2">
                {preview.items.map((item) => (
                  <label
                    key={item.line}
                    className="flex items-start gap-2 break-all"
                  >
                    <input
                      type="checkbox"
                      checked={!excluded.includes(item.line)}
                      onChange={(e) =>
                        setExcluded(
                          e.target.checked
                            ? excluded.filter((n) => n !== item.line)
                            : [...excluded, item.line],
                        )
                      }
                    />
                    <span>
                      第 {item.line} 行 · <strong>{item.label}</strong>{" "}
                      {item.value}
                    </span>
                  </label>
                ))}
              </div>
              {over && (
                <p role="alert">
                  每份事实表最多 {limits.groups} 个分组、{limits.items}{" "}
                  项事实，请减少分组或勾选数量。
                </p>
              )}
              <Button
                size="sm"
                disabled={disabled || !selected.length || over}
                onClick={() => {
                  onAdd(
                    file.name
                      .replace(/\.m(?:ark)?d$/iu, "")
                      .trim()
                      .slice(0, limits.title) || "公司资料",
                    selected,
                  );
                  setFile(null);
                }}
              >
                加入事实表草稿（{selected.length}）
              </Button>
            </>
          )}
          <Button variant="ghost" size="sm" onClick={() => setFile(null)}>
            取消导入
          </Button>
        </div>
      )}
    </details>
  );
}
