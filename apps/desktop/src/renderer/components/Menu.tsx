import * as RadixMenu from "@radix-ui/react-dropdown-menu";
import type { LucideIcon } from "lucide-react";
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";

export function Menu({
  trigger,
  children,
  align = "end",
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: "start" | "end";
}) {
  return (
    <RadixMenu.Root>
      <RadixMenu.Trigger asChild>{trigger}</RadixMenu.Trigger>
      <RadixMenu.Portal>
        <RadixMenu.Content
          align={align}
          sideOffset={4}
          className="z-50 min-w-44 rounded-md border border-line bg-surface p-1 shadow-pop"
        >
          {children}
        </RadixMenu.Content>
      </RadixMenu.Portal>
    </RadixMenu.Root>
  );
}

type MenuItemProps = {
  icon?: LucideIcon;
  children: ReactNode;
  onSelect?: () => void;
  checked?: boolean;
  /** 功能尚未实现时传入说明，菜单项置灰并在右侧显示。 */
  unavailable?: string;
  danger?: boolean;
};

export function MenuItem({
  icon: Icon,
  children,
  onSelect,
  checked,
  unavailable,
  danger,
}: MenuItemProps) {
  return (
    <RadixMenu.Item
      disabled={Boolean(unavailable)}
      onSelect={onSelect}
      className={cn(
        "flex h-7 items-center gap-2 rounded-sm px-2 text-sm outline-none",
        "data-[highlighted]:bg-muted data-[disabled]:text-fg-subtle",
        danger ? "text-failed-fg" : "text-fg",
      )}
    >
      {Icon && <Icon className="size-3.5" strokeWidth={1.75} />}
      <span className="flex-1">{children}</span>
      {unavailable && <span className="text-2xs">{unavailable}</span>}
      {checked && <Check className="size-3.5 text-accent-text" />}
    </RadixMenu.Item>
  );
}

export function MenuSeparator() {
  return <RadixMenu.Separator className="my-1 h-px bg-line" />;
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return (
    <RadixMenu.Label className="px-2 pt-1 pb-0.5 text-2xs font-medium text-fg-subtle">
      {children}
    </RadixMenu.Label>
  );
}
