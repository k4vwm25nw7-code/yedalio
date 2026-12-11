// Hebrew date/time formatting, always in Israel time.
import { TIME_ZONE, weekdayOf, WEEKDAYS } from './domain';

const dateTime = new Intl.DateTimeFormat('he-IL', { timeZone: TIME_ZONE, dateStyle: 'full', timeStyle: 'short' });
const time = new Intl.DateTimeFormat('he-IL', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function formatDateTime(iso: string): string {
  return dateTime.format(new Date(iso));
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
