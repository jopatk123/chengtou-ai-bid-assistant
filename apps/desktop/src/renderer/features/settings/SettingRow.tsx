import type { ReactNode } from "react";

type SettingRowProps = {
  label: string;
  hint?: string;
  children: ReactNode;
};

/** 设置项一行：左侧名称与说明，右侧当前值。 */
export function SettingRow({ label, hint, children }: SettingRowProps) {
  return (
    <div className="flex items-start gap-6 border-b border-line px-4 py-3 last:border-b-0">
      <div className="w-44 shrink-0">
        <div className="text-sm font-medium text-fg">{label}</div>
        {hint && <div className="mt-0.5 text-xs text-fg-subtle">{hint}</div>}
      </div>
      <div className="min-w-0 flex-1 text-sm text-fg">{children}</div>
    </div>
  );
}

export function Mono({ children }: { children: ReactNode }) {
  return (
    <span className="selectable font-mono text-[0.92em] break-words text-fg">
      {children}
    </span>
  );
}
