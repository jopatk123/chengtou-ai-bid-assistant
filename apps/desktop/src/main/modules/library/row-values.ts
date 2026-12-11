/** 读库时的取值助手：可空列与 JSON 字符串数组列的读法各只写一处。 */

export function optionalText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

export function parseStringArray(value: unknown): string[] {
  if (typeof value !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}
