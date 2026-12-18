import { expect, test } from "vitest";
import { localCalendarDay } from "@chengtou/contracts";

test("按本机日历日格式化，不固定东八区", () => {
  expect(localCalendarDay(new Date(2026, 0, 5, 1, 2, 3))).toBe("2026-01-05");
  expect(localCalendarDay(new Date(2026, 11, 18, 23, 59, 59))).toBe(
    "2026-12-18",
  );
});
