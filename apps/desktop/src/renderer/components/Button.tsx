import type { LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "../lib/cn";
import { Tooltip } from "./Tooltip";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  icon?: LucideIcon;
  /** 功能尚未实现时传入说明：按钮置灰，悬停显示原因，不触发任何操作。 */
  unavailable?: string;
};

const VARIANTS: Record<Variant, string> = {
  primary:
    "border-transparent bg-accent text-fg-on-accent hover:bg-accent-hover",
  secondary: "border-line-strong bg-surface text-fg hover:bg-subtle",
  ghost:
    "border-transparent bg-transparent text-fg-muted hover:bg-muted hover:text-fg",
  danger: "border-transparent bg-failed-fg text-fg-on-status hover:opacity-90",
};

const SIZES: Record<Size, string> = {
  sm: "h-7 gap-1.5 px-2.5 text-sm",
  md: "h-8 gap-2 px-3.5 text-base",
};

export function Button({
  variant = "secondary",
  size = "md",
  icon: Icon,
  unavailable,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonProps) {
  const button = (
    <button
      type={type}
      disabled={disabled || Boolean(unavailable)}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-md border font-medium whitespace-nowrap transition-colors",
        "disabled:pointer-events-none disabled:opacity-45",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
    >
      {Icon && <Icon className="size-3.5 shrink-0" strokeWidth={1.75} />}
      {children}
    </button>
  );
  if (!unavailable) return button;
  return (
    <Tooltip content={unavailable}>
      <span tabIndex={0} className="inline-flex rounded-md" aria-disabled>
        {button}
      </span>
    </Tooltip>
  );
}

type IconButtonProps = Omit<ButtonProps, "icon" | "children" | "variant"> & {
  icon: LucideIcon;
  label: string;
  active?: boolean;
};

export function IconButton({
  icon: Icon,
  label,
  active,
  unavailable,
  className,
  size = "md",
  ...rest
}: IconButtonProps) {
  return (
    <Tooltip content={unavailable ?? label}>
      <span className="inline-flex">
        <button
          type="button"
          aria-label={label}
          disabled={Boolean(unavailable)}
          className={cn(
            "inline-flex items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-muted hover:text-fg",
            "disabled:pointer-events-none disabled:opacity-40",
            size === "sm" ? "size-6" : "size-7",
            active && "bg-muted text-fg",
            className,
          )}
          {...rest}
        >
          <Icon className="size-4" strokeWidth={1.75} />
        </button>
      </span>
    </Tooltip>
  );
}
