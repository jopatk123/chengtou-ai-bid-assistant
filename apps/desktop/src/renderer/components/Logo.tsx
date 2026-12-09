import horizontal from "@brand/logo-horizontal.png";
import mark from "@brand/logo-mark.png";
import vertical from "@brand/logo-vertical.png";
import { cn } from "../lib/cn";

const SOURCES = { mark, horizontal, vertical } as const;
const ALT = "福建省二建建设集团有限公司";

type LogoProps = {
  variant: keyof typeof SOURCES;
  className?: string;
};

export function Logo({ variant, className }: LogoProps) {
  return (
    <img
      src={SOURCES[variant]}
      alt={ALT}
      draggable={false}
      className={cn("block object-contain select-none", className)}
    />
  );
}
