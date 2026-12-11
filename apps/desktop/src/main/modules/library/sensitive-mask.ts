import type { LibrarySensitive } from "@chengtou/contracts";

const head = 4;
const tail = 4;
/** 首尾各留 4 位时，中间至少还要遮蔽 4 位，否则短值会被首尾拼回原值。 */
const minimumMasked = 4;

/**
 * 敏感字段只回传脱敏值：够长时保留首尾各 4 个字符，中间按原长度遮蔽；
 * 不足 12 个字符时全部遮蔽。
 */
export function maskSensitive(value: string | null): LibrarySensitive | null {
  if (value === null || value === "") return null;
  if (value.length < head + tail + minimumMasked)
    return { masked: "*".repeat(value.length) };
  return {
    masked:
      value.slice(0, head) +
      "*".repeat(value.length - head - tail) +
      value.slice(value.length - tail),
  };
}
