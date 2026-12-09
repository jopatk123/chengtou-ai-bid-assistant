import type { ReactNode } from "react";

type PageHeaderProps = {
  title: string;
  description?: ReactNode;
  leading?: ReactNode;
  actions?: ReactNode;
};

export function PageHeader({
  title,
  description,
  leading,
  actions,
}: PageHeaderProps) {
  return (
    <div className="flex shrink-0 items-center gap-4 border-b border-line bg-surface px-6 py-4">
      {leading}
      <div className="min-w-0">
        <h1 className="text-xl font-semibold text-fg">{title}</h1>
        {description && (
          <p className="mt-0.5 text-sm text-fg-subtle">{description}</p>
        )}
      </div>
      <div className="ml-auto flex items-center gap-2">{actions}</div>
    </div>
  );
}
