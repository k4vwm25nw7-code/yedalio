// Hebrew date/time formatting, always in Israel time.
import { TIME_ZONE, weekdayOf, WEEKDAYS } from './domain';

const date = new Intl.DateTimeFormat('he-IL', { timeZone: TIME_ZONE, dateStyle: 'full' });
const time = new Intl.DateTimeFormat('he-IL', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function formatDate(iso: string): string {
  return date.format(new Date(iso));
}

// "16:00–17:00" kept left-to-right inside Hebrew text (an LTR isolate), so
// the bidi algorithm does not swap the two times.
export function formatTimeRange(start: Date | string, end: Date | string): string {
  return `\u2066${formatTime(start)}–${formatTime(end)}\u2069`;
}

const month = new Intl.DateTimeFormat('he-IL', { timeZone: TIME_ZONE, month: 'short' });

// Short Hebrew month of an instant in Israel time, e.g. "דצמ׳".
export function formatMonthShort(iso: string): string {
  return month.format(new Date(iso));
}

export function formatTime(instant: Date | string): string {
  return time.format(typeof instant === 'string' ? new Date(instant) : instant);
}

// "YYYY-MM-DD" -> "12/1"
export function formatShortDay(day: string): string {
  const [, m, d] = day.split('-').map(Number);
  return `${d}/${m}`;
}

// "YYYY-MM-DD" -> "יום ראשון 12/1"
export function formatDayLabel(day: string): string {
  return `יום ${WEEKDAYS[weekdayOf(day)]} ${formatShortDay(day)}`;
}
