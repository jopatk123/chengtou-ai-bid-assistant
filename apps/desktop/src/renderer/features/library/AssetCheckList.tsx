import type { LibraryAsset } from "@chengtou/contracts";
import { useMutation } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";

/**
 * 资信条目关联证件图片的勾选列表：条目只记图片 ID，图片本体留在资料库；
 * 就地可用系统默认程序打开核对。
 */
export function AssetCheckList({
  label,
  assets,
  selected,
  onToggle,
}: {
  label: string;
  assets: LibraryAsset[];
  selected: string[];
  onToggle: (assetId: string, checked: boolean) => void;
}) {
  const [openFailed, setOpenFailed] = useState(false);
  const open = useMutation({
    mutationFn: (assetId: string) => window.library.openAsset(assetId),
    onSuccess: () => setOpenFailed(false),
    onError: () => setOpenFailed(true),
  });

  return (
    <div className="space-y-1.5">
      <span className="block text-sm font-medium text-fg">{label}</span>
      {assets.length === 0 ? (
        <p className="text-xs text-fg-subtle">
          资料库还没有证件图片，请先到「证件图片」页导入。
        </p>
      ) : (
        <ul className="max-h-40 space-y-1 overflow-auto rounded-md border border-line p-2">
          {assets.map((asset) => (
            <li key={asset.id} className="flex items-center gap-2">
              <label className="flex min-w-0 flex-1 items-center gap-2 text-sm text-fg">
                <input
                  type="checkbox"
                  checked={selected.includes(asset.id)}
                  onChange={(event) =>
                    onToggle(asset.id, event.currentTarget.checked)
                  }
                />
                <span className="truncate">{asset.name}</span>
                <Badge outline>{asset.kind}</Badge>
              </label>
              <Button
                size="sm"
                icon={ExternalLink}
                disabled={open.isPending}
                onClick={() => open.mutate(asset.id)}
              >
                打开
              </Button>
            </li>
          ))}
        </ul>
      )}
      {openFailed && (
        <p role="alert" className="text-sm text-failed-fg">
          无法打开该图片。
        </p>
      )}
    </div>
  );
}
