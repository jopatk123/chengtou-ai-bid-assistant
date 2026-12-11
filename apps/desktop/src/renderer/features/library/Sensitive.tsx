import type { LibrarySensitive } from "@chengtou/contracts";
import { Lock } from "lucide-react";
import { Tooltip } from "../../components/Tooltip";

/** 脱敏展示敏感字段，并说明使用边界。 */
export function Sensitive({ value }: { value: LibrarySensitive | null }) {
  if (!value) return <span className="text-fg-subtle">未填写</span>;
  return (
    <Tooltip content="敏感字段：只用于商务回填，不进入技术写作">
      <span className="inline-flex items-center gap-1 font-mono text-fg">
        {value.masked}
        <Lock className="size-3 text-fg-subtle" strokeWidth={2} />
      </span>
    </Tooltip>
  );
}
