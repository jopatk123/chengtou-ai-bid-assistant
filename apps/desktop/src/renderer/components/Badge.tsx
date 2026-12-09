import type { ReactNode } from "react";
import { cn } from "../lib/cn";

export type Tone =
  "neutral" | "running" | "pending" | "done" | "stale" | "failed" | "accent";

const SOFT: Record<Tone, string> = {
  neutral: "bg-neutral-soft text-neutral-fg",
  running: "bg-running-soft text-running-fg",
  pending: "bg-pending-soft text-pending-fg",
  done: "bg-done-soft text-done-fg",
  stale: "bg-stale-soft text-stale-fg",
  failed: "bg-failed-soft text-failed-fg",
  accent: "bg-accent-soft text-accent-text",
};

export const DOT: Record<Tone, string> = {
  neutral: "bg-neutral-fg/60",
  running: "bg-running-fg",
  pending: "bg-pending-fg",
  done: "bg-done-fg",
  stale: "bg-stale-fg",
  failed: "bg-failed-fg",
  accent: "bg-accent-text",
};

type BadgeProps = {
  tone?: Tone;
  dot?: boolean;
  outline?: boolean;
  children: ReactNode;
  className?: string;
};

export function Badge({
  tone = "neutral",
  dot,
  outline,
  children,
  className,
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1.5 rounded-sm px-1.5 text-xs font-medium whitespace-nowrap",
        outline ? "border border-line-strong text-fg-muted" : SOFT[tone],
        className,
      )}
    >
      {dot && <span className={cn("size-1.5 rounded-full", DOT[tone])} />}
      {children}
    </span>
  );
}

export function StatusDot({
  tone,
  className,
}: {
  tone: Tone;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-2 shrink-0 rounded-full",
        DOT[tone],
        className,
      )}
    />
  );
}
