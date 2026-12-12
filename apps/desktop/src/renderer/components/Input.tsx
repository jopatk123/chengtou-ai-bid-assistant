import { Search } from "lucide-react";
import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
} from "react";
import { cn } from "../lib/cn";

const FIELD =
  "h-8 w-full rounded-md border border-line-strong bg-surface px-2.5 text-base text-fg placeholder:text-fg-subtle selectable " +
  "focus:border-accent focus:ring-2 focus:ring-accent-ring focus:outline-none disabled:bg-subtle disabled:text-fg-subtle";

export function Input({
  className,
  ...rest
}: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(FIELD, className)} {...rest} />;
}

export function Select({
  className,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(FIELD, className)} {...rest} />;
}

export function SearchInput({
  className,
  ...rest
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={cn("relative", className)}>
      <Search
        className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle"
        strokeWidth={1.75}
      />
      <input
        type="search"
        className={cn(FIELD, "h-7 pl-8 text-sm")}
        {...rest}
      />
    </div>
  );
}

type FieldProps = {
  label: string;
  hint?: string;
  children: ReactNode;
};

export function Field({ label, hint, children }: FieldProps) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-fg">{label}</span>
      {children}
      {hint && (
        <span className="mt-1 block text-xs text-fg-subtle">{hint}</span>
      )}
    </label>
  );
}
