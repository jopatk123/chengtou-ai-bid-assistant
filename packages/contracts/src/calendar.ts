/** 本机日历日 `YYYY-MM-DD`，与证书有效期按日比较。不用固定时区。 */
export function localCalendarDay(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
