/**
 * What: Names the calendar day on this computer's clock, as YYYY-MM-DD.
 * Why: Backups and reports are daily for the person who reads them, not in UTC.
 */
export function toLocalDate(time: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}`;
}
