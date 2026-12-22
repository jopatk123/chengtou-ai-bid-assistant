import horizontal from "@brand/logo-horizontal.png";
import horizontalDark from "@brand/logo-horizontal-dark.png";
import mark from "@brand/logo-mark.png";
import vertical from "@brand/logo-vertical.png";
import verticalDark from "@brand/logo-vertical-dark.png";
import { useResolvedTheme } from "../stores/appearance";
import { cn } from "../lib/cn";

/** 福州城投集团标识。mark 为纯图形，horizontal/vertical 为带字标组合。 */
export type LogoVariant = "mark" | "horizontal" | "vertical";

const ALT = "福州城投集团";

type LogoProps = {
  variant: LogoVariant;
  className?: string;
};

const SOURCES = {
  light: { mark, horizontal, vertical },
  // 深色模式下字标反白，图形保持原色。
  dark: { mark, horizontal: horizontalDark, vertical: verticalDark },
} as const;

/**
 * 品牌标识。含字标的变体会随当前生效主题切换浅色/深色版本，
 * 纯图形 mark 两个主题共用一张。
 */
export function Logo({ variant, className }: LogoProps) {
  const theme = useResolvedTheme();
  return (
    <img
      src={SOURCES[theme][variant]}
      alt={ALT}
      draggable={false}
      className={cn("block object-contain select-none", className)}
    />
  );
}
