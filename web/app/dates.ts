export function isCalendarDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

/** The same date `months` calendar months earlier, or that month's last day if it is shorter. */
export function monthsBefore(date: string, months: number): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const lastOfMonth = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 - months, Math.min(day, lastOfMonth))).toISOString().slice(0, 10);
}

export function calendarDaysBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000;
}

/** Today in India (YYYY-MM-DD), wherever the server runs. */
export function todayInIndia(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

/** The date (YYYY-MM-DD) and time (HH:MM) on this machine's clock. */
export function localDateAndTime(at: Date): { date: string; time: string } {
  const twoDigits = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${at.getFullYear()}-${twoDigits(at.getMonth() + 1)}-${twoDigits(at.getDate())}`,
    time: `${twoDigits(at.getHours())}:${twoDigits(at.getMinutes())}`,
  };
}

/** For a file's name, e.g. `2026-12-31-1830`. */
export function localFileStamp(at: Date): string {
  const { date, time } = localDateAndTime(at);
  return `${date}-${time.replace(":", "")}`;
}
