import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";

type EmptyStateProps = {
  icon?: LucideIcon;
  illustration?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
};

export function EmptyState({
  icon: Icon,
  illustration,
  title,
  description,
  actions,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center px-6 py-10 text-center",
        className,
      )}
    >
      {illustration}
      {Icon && !illustration && (
        <div className="mb-3 flex size-10 items-center justify-center rounded-lg border border-line bg-subtle text-fg-subtle">
          <Icon className="size-5" strokeWidth={1.5} />
        </div>
      )}
      <p className="text-md font-medium text-fg">{title}</p>
      {description && (
        <p className="mt-1 max-w-sm text-sm text-fg-subtle">{description}</p>
      )}
      {actions && <div className="mt-4 flex gap-2">{actions}</div>}
    </div>
  );
}
