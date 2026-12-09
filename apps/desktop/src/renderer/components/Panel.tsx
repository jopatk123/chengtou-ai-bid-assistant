import type { ReactNode } from "react";
import { cn } from "../lib/cn";

type PanelHeaderProps = {
  title: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
};

export function PanelHeader({
  title,
  meta,
  actions,
  className,
}: PanelHeaderProps) {
  return (
    <div
      className={cn(
        "flex h-9 shrink-0 items-center gap-2 border-b border-line bg-subtle px-3",
        className,
      )}
    >
      <h2 className="text-sm font-semibold text-fg">{title}</h2>
      {meta && (
        <span className="text-xs text-fg-subtle tabular-nums">{meta}</span>
      )}
      <div className="ml-auto flex items-center gap-0.5">{actions}</div>
    </div>
  );
}

type SectionProps = {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  flush?: boolean;
};

export function Section({
  title,
  description,
  actions,
  children,
  className,
  flush,
}: SectionProps) {
  return (
    <section
      className={cn("rounded-lg border border-line bg-surface", className)}
    >
      <header className="flex min-h-11 items-center gap-3 border-b border-line px-4 py-2">
        <div className="min-w-0">
          <h3 className="text-md font-semibold text-fg">{title}</h3>
          {description && (
            <p className="text-xs text-fg-subtle">{description}</p>
          )}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {actions}
        </div>
      </header>
      <div className={flush ? undefined : "p-4"}>{children}</div>
    </section>
  );
}
