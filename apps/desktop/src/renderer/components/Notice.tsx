import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";

type NoticeTone = "info" | "neutral" | "stale" | "failed";

const TONES: Record<NoticeTone, string> = {
  info: "border-running-fg/25 bg-running-soft text-running-fg",
  neutral: "border-line bg-subtle text-fg-muted",
  stale: "border-stale-fg/25 bg-stale-soft text-stale-fg",
  failed: "border-failed-fg/25 bg-failed-soft text-failed-fg",
};

type NoticeProps = {
  tone: NoticeTone;
  icon: LucideIcon;
  title?: string;
  children: ReactNode;
  className?: string;
};

export function Notice({
  tone,
  icon: Icon,
  title,
  children,
  className,
}: NoticeProps) {
  return (
    <div
      className={cn(
        "flex gap-2.5 rounded-md border px-3 py-2.5 text-sm",
        TONES[tone],
        className,
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div>
        {title && <div className="font-semibold">{title}</div>}
        <div className={title ? "mt-0.5" : undefined}>{children}</div>
      </div>
    </div>
  );
}
