import * as RadixTabs from "@radix-ui/react-tabs";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";

export const Tabs = RadixTabs.Root;
export const TabsContent = RadixTabs.Content;

export function TabsList({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <RadixTabs.List
      className={cn(
        "flex h-9 shrink-0 items-stretch gap-4 border-b border-line px-3",
        className,
      )}
    >
      {children}
    </RadixTabs.List>
  );
}

type TabProps = {
  value: string;
  children: ReactNode;
  count?: number;
  countTone?: "neutral" | "attention";
};

export function Tab({
  value,
  children,
  count,
  countTone = "neutral",
}: TabProps) {
  return (
    <RadixTabs.Trigger
      value={value}
      className={cn(
        "relative inline-flex items-center gap-1.5 text-sm text-fg-muted transition-colors outline-none hover:text-fg",
        "data-[state=active]:font-semibold data-[state=active]:text-fg",
        "after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full data-[state=active]:after:bg-accent",
      )}
    >
      {children}
      {count !== undefined && (
        <span
          className={cn(
            "min-w-4 rounded-sm px-1 text-center text-2xs font-semibold tabular-nums",
            countTone === "attention" && count > 0
              ? "bg-stale-soft text-stale-fg"
              : "bg-muted text-fg-subtle",
          )}
        >
          {count}
        </span>
      )}
    </RadixTabs.Trigger>
  );
}

type SegmentedProps<T extends string> = {
  value: T;
  options: readonly { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
  label: string;
};

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: SegmentedProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex h-7 items-stretch rounded-md border border-line-strong bg-subtle p-0.5"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            "rounded-sm px-2.5 text-sm text-fg-muted transition-colors hover:text-fg",
            option.value === value &&
              "bg-surface font-medium text-fg shadow-[0_1px_2px_rgb(0_0_0/0.08)]",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
