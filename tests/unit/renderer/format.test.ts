import { describe, expect, it } from "vitest";
import {
  daysUntil,
  formatBytes,
  formatDate,
  formatDuration,
} from "../../../apps/desktop/src/renderer/lib/format";

describe("界面格式化", () => {
  const now = new Date("2026-12-09T08:00:00+08:00").getTime();

  it("剩余天数向上取整，过期为负", () => {
    expect(daysUntil("2026-12-16T09:00:00+08:00", now)).toBe(8);
    expect(daysUntil("2026-12-09T09:00:00+08:00", now)).toBe(1);
    expect(daysUntil("2026-12-08T08:00:00+08:00", now)).toBe(-1);
  });

  it("日期带年份", () => {
    expect(formatDate("2026-09-01T12:00:00+08:00")).toBe("2026/09/01");
  });

  it("文件大小与耗时取合适单位", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(88_064)).toBe("86 KB");
    expect(formatBytes(2_516_480)).toBe("2.4 MB");
    expect(formatDuration(800)).toBe("800 ms");
    expect(formatDuration(48_300)).toBe("48.3 s");
    expect(formatDuration(125_000)).toBe("2 分 5 秒");
    expect(formatDuration(119_600)).toBe("2 分");
    expect(formatDuration(720_000)).toBe("12 分");
    expect(formatDuration(5_400_000)).toBe("1 小时 30 分");
  });
});
