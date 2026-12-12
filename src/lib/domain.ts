// Single source of truth for domain constants and pure rules.
// Keep this file import-free so `node --test` can load it with type stripping.

export const REGIONS = [
  'צפון',
  'חיפה',
  'מרכז',
  'תל אביב',
  'ירושלים',
  'דרום',
  'יהודה ושומרון',
  'אונליין',
] as const;

export const LEVELS = ['יסודי', 'חטיבת ביניים', 'בגרויות', 'פסיכומטרי'] as const;

export const SUBJECTS = [
  'מתמטיקה',
  'אנגלית',
  'לשון',
  'פיזיקה',
  'כימיה',
  'ביולוגיה',
  'היסטוריה',
  'תנ"ך',
  'מדעי המחשב',
  'אזרחות',
  'ספרות',
  'ערבית',
  'פסיכומטרי כמותי',
  'פסיכומטרי מילולי',
  'פסיכומטרי אנגלית',
] as const;

// Music is a second domain. A tutor may list subjects from both.
export const MUSIC_LEVELS = ['מתחילים', 'ממשיכים', 'מתקדמים'] as const;

export const MUSIC_SUBJECTS = [
  'גיטרה',
  'פסנתר',
  'שירה',
  'תופים',
  'כינור',
  'גיטרה בס',
  'יוקולילי',
  'סקסופון',
  'חליל',
  'תאוריה מוזיקלית',
] as const;

// Shown first when no domain is chosen; the rest wait behind "הצגת הכל".
export const POPULAR_SUBJECTS = [
  'מתמטיקה',
  'אנגלית',
  'לשון',
  'פיזיקה',
  'מדעי המחשב',
  'גיטרה',
  'פסנתר',
  'שירה',
] as const satisfies readonly ((typeof SUBJECTS)[number] | (typeof MUSIC_SUBJECTS)[number])[];

export const DOMAINS = {
  academic: 'לימודים',
  music: 'מוזיקה',
} as const;

export type Domain = keyof typeof DOMAINS;

const listed = (list: readonly string[], value: string) => list.some((item) => item === value);

export function subjectsOf(domain: Domain): readonly string[] {
  return domain === 'academic' ? SUBJECTS : MUSIC_SUBJECTS;
}

export function levelsOf(domain: Domain): readonly string[] {
  return domain === 'academic' ? LEVELS : MUSIC_LEVELS;
}

// Academic first, then music, when the tutor teaches both.
export function tutorDomains(subjects: readonly string[]): Domain[] {
  const domains: Domain[] = [];
  if (subjects.some((s) => listed(SUBJECTS, s))) domains.push('academic');
  if (subjects.some((s) => listed(MUSIC_SUBJECTS, s))) domains.push('music');
  return domains;
}

function levelDomain(level: string): Domain | null {
  if (listed(LEVELS, level)) return 'academic';
  if (listed(MUSIC_LEVELS, level)) return 'music';
  return null;
}

// Hebrew error, or null when every selected subject has a level of its domain
// and every selected level has a subject of its domain.
export function subjectLevelError(subjects: readonly string[], levels: readonly string[]): string | null {
  if (subjects.length === 0) return 'יש לבחור לפחות מקצוע אחד';
  if (subjects.some((s) => !listed(SUBJECTS, s) && !listed(MUSIC_SUBJECTS, s))) return 'יש מקצוע שאינו ברשימה';
  if (levels.some((l) => levelDomain(l) === null)) return 'יש שלב שאינו ברשימה';
  const domains = tutorDomains(subjects);
  if (domains.includes('academic') && !levels.some((l) => listed(LEVELS, l))) return 'יש לבחור לפחות שלב אחד';
  if (domains.includes('music') && !levels.some((l) => listed(MUSIC_LEVELS, l))) return 'יש לבחור לפחות רמת נגינה אחת';
  if (levels.some((l) => levelDomain(l) === 'academic') && !domains.includes('academic')) return 'נבחר שלב בלי מקצוע';
  if (levels.some((l) => levelDomain(l) === 'music') && !domains.includes('music')) return 'נבחרה רמת נגינה בלי כלי נגינה';
  return null;
}

// Payment links must be https on one of these domains or their subdomains.
export const PAYMENT_HOSTS = ['payboxapp.com', 'bit.co.il', 'bitpay.co.il'] as const;

export const NOTE_MAX = 500;

export type Region = (typeof REGIONS)[number];
export type Level = (typeof LEVELS)[number];
export type Subject = (typeof SUBJECTS)[number];
export type TutorStatus = 'pending' | 'approved' | 'rejected';
export type BookingStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled';

export type Tutor = {
  id: string;
  display_name: string;
  photo_url: string | null;
  bio: string;
  subjects: string[];
  levels: string[];
  regions: string[];
  online: boolean;
  in_person: boolean;
  // The cheapest lesson type; null until the tutor adds one.
  price_ils: number | null;
  status: TutorStatus;
  is_demo: boolean;
} & TutorContact &
  TutorSettings;

// Public contact details, all optional. Phones are stored as +9725XXXXXXXX.
export type TutorContact = {
  phone: string | null;
  email: string | null;
  whatsapp: string | null;
};

export type TutorFilters = {
  domain?: Domain;
  region?: string;
  level?: string;
  subject?: string;
  mode?: 'online' | 'in_person';
  maxPrice?: number;
};

// A PostgREST filter: `column=operator.value` in the query string.
// `ov` is array overlap, so a tutor who teaches both domains matches either.
export type QueryFilter = { column: string; operator: 'cs' | 'eq' | 'lte' | 'ov'; value: string };

// Postgres array literal with every element quoted, so spaces, commas, braces
// and quotes (e.g. 'תנ"ך') survive as one element.
export function pgArrayLiteral(values: readonly string[]): string {
  return `{${values.map((v) => `"${v.replace(/[\\"]/g, '\\$&')}"`).join(',')}}`;
}

// Server-side browse filters for the tutors table.
export function tutorQueryFilters(f: TutorFilters): QueryFilter[] {
  const out: QueryFilter[] = [];
  if (f.domain) out.push({ column: 'subjects', operator: 'ov', value: pgArrayLiteral(subjectsOf(f.domain)) });
  if (f.region) out.push({ column: 'regions', operator: 'cs', value: pgArrayLiteral([f.region]) });
  if (f.level) out.push({ column: 'levels', operator: 'cs', value: pgArrayLiteral([f.level]) });
  if (f.subject) out.push({ column: 'subjects', operator: 'cs', value: pgArrayLiteral([f.subject]) });
  if (f.mode) out.push({ column: f.mode, operator: 'eq', value: 'true' });
  if (f.maxPrice !== undefined) out.push({ column: 'price_ils', operator: 'lte', value: String(f.maxPrice) });
  return out;
}

// Returns a Hebrew error message, or null when the note is valid (it is optional).
export function validateBooking(input: { note: string }): string | null {
  if (input.note.trim().length > NOTE_MAX) return `ההודעה ארוכה מדי (עד ${NOTE_MAX} תווים)`;
  return null;
}

// Parses the link the way the browser will and returns its normalized form
// (the value to save), or a Hebrew error message.
export function normalizePaymentUrl(input: string): { url: string } | { error: string } {
  let parsed: URL;
  try {
    parsed = new URL(input.trim());
  } catch {
    return { error: 'קישור התשלום חייב להתחיל ב-https://' };
  }
  if (parsed.protocol !== 'https:') return { error: 'קישור התשלום חייב להתחיל ב-https://' };
  const host = parsed.hostname;
  const allowed =
    !parsed.username &&
    !parsed.password &&
    PAYMENT_HOSTS.some((d) => host === d || host.endsWith(`.${d}`));
  return allowed ? { url: parsed.href } : { error: 'יש להזין קישור PayBox או Bit' };
}

// Contact and photo ---------------------------------------------------------

export const EMAIL_MAX = 254;
export const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const AVATAR_SIZE = 512;
export const AVATAR_MAX_BYTES = 300 * 1024;

// Israeli mobile numbers only: 05X-XXXXXXX with optional spaces and dashes,
// or +9725… / 9725…. Mirrored in SQL by the 0007 backfill.
export function normalizeIsraeliPhone(input: string): { phone: string } | { error: string } {
  const digits = input.replace(/[\s-]/g, '');
  const match = /^0(5\d{8})$/.exec(digits) ?? /^\+?972(5\d{8})$/.exec(digits);
  if (!match) return { error: 'יש להזין מספר נייד ישראלי, למשל 050-1234567' };
  return { phone: `+972${match[1]}` };
}

// "+972501234567" -> "050-1234567"
export function formatIsraeliPhone(phone: string): string {
  const local = `0${phone.slice(4)}`;
  return `${local.slice(0, 3)}-${local.slice(3)}`;
}

// "+972501234567" -> "https://wa.me/972501234567"
export function whatsappLink(phone: string): string {
  return `https://wa.me/${phone.slice(1)}`;
}

export function normalizeEmail(input: string): { email: string } | { error: string } {
  const email = input.trim();
  if (email.length > EMAIL_MAX || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: 'כתובת המייל אינה תקינה' };
  }
  return { email };
}

export function isAllowedImageType(mime: string): boolean {
  return (AVATAR_TYPES as readonly string[]).includes(mime);
}

// The centred square of a width x height image, for a cover crop.
export function coverCrop(width: number, height: number): { sx: number; sy: number; size: number } {
  const size = Math.min(width, height);
  return { sx: Math.floor((width - size) / 2), sy: Math.floor((height - size) / 2), size };
}

const TRANSITIONS: Record<BookingStatus, readonly BookingStatus[]> = {
  pending: ['confirmed', 'declined', 'cancelled'],
  confirmed: ['cancelled'],
  declined: [],
  cancelled: [],
};

export function canTransition(from: string, to: string): boolean {
  if (!Object.hasOwn(TRANSITIONS, from)) return false;
  return TRANSITIONS[from as BookingStatus].includes(to as BookingStatus);
}

export const ACTIVE_STATUSES: readonly BookingStatus[] = ['pending', 'confirmed'];

// Calendar ------------------------------------------------------------------
// Every local time is Asia/Jerusalem. A day is "YYYY-MM-DD"; times of day are
// minutes from local midnight.

export const TIME_ZONE = 'Asia/Jerusalem';
export const SLOT_STEP_MIN = 15;
export const DAY_START_MIN = 6 * 60;
export const DAY_END_MIN = 24 * 60;
export const LESSON_MINUTES = [30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180] as const;
export const REVIEW_MAX = 300;
export const WEEKDAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'] as const;

export type TutorSettings = {
  buffer_min: number;
  horizon_days: number;
  min_notice_hours: number;
  cancel_window_hours: number;
  auto_confirm: boolean;
};

export const SETTINGS_LIMITS = {
  buffer_min: { min: 0, max: 60, label: 'הפסקה בין שיעורים (דקות)' },
  horizon_days: { min: 1, max: 60, label: 'כמה ימים מראש אפשר להזמין' },
  min_notice_hours: { min: 0, max: 72, label: 'התראה מינימלית (שעות)' },
  cancel_window_hours: { min: 0, max: 72, label: 'ביטול עד (שעות לפני השיעור)' },
} as const;

export type NumericSetting = keyof typeof SETTINGS_LIMITS;

export type LessonType = { id: string; tutor_id: string; name: string; minutes: number; price_ils: number };
export type AvailabilityRule = { id: string; tutor_id: string; weekday: number; start_min: number; end_min: number };
export type TimeOff = { id: string; tutor_id: string; first_day: string; last_day: string };
// A blocked time range [start, end). Rows without a status come from
// tutor_busy, which returns only active bookings.
export type BusyRange = { start: string; end: string; status?: BookingStatus };

export type JerusalemParts = {
  day: string;
  year: number;
  month: number;
  date: number;
  hour: number;
  minute: number;
  weekday: number;
};

const partsFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function parseDayParts(day: string): [number, number, number] {
  const [y, m, d] = day.split('-').map(Number);
  return [y, m, d];
}

export function weekdayOf(day: string): number {
  const [y, m, d] = parseDayParts(day);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = parseDayParts(day);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = parseDayParts(from);
  const [y2, m2, d2] = parseDayParts(to);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

// [year, month, date, hour, minute, second] of an instant on Israel's clocks.
function wallClock(instant: Date): number[] {
  const f = Object.fromEntries(partsFormat.formatToParts(instant).map((p) => [p.type, p.value]));
  return [f.year, f.month, f.day, f.hour, f.minute, f.second].map(Number);
}

// Wall-clock fields of an instant in Israel.
export function jerusalemParts(instant: Date): JerusalemParts {
  const [year, month, date, hour, minute] = wallClock(instant);
  const day = `${year}-${pad(month)}-${pad(date)}`;
  return { day, year, month, date, hour, minute, weekday: weekdayOf(day) };
}

export function jerusalemDay(instant: Date): string {
  return jerusalemParts(instant).day;
}

// Israel's UTC offset (minutes) at an instant.
function offsetAt(instant: number): number {
  const [y, mo, d, h, mi, sec] = wallClock(new Date(instant));
  return Math.round((Date.UTC(y, mo - 1, d, h, mi, sec) - Math.floor(instant / 1000) * 1000) / 60_000);
}

// The instant of an Israel wall-clock time (day + minutes from midnight).
export function zonedToUtc(day: string, minutes: number): Date {
  const [y, m, d] = parseDayParts(day);
  const asUtc = Date.UTC(y, m - 1, d, 0, minutes);
  const first = asUtc - offsetAt(asUtc) * 60_000;
  return new Date(asUtc - offsetAt(first) * 60_000);
}

// "HH:MM" on the 15-minute grid between 06:00 and 24:00, as minutes; else null.
export function parseTimeOfDay(input: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(input.trim());
  if (!match) return null;
  const [h, m] = [Number(match[1]), Number(match[2])];
  const total = h * 60 + m;
  if (m >= 60 || total % SLOT_STEP_MIN !== 0 || total < DAY_START_MIN || total > DAY_END_MIN) return null;
  return total;
}

export function formatTimeOfDay(minutes: number): string {
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

// A real calendar date "YYYY-MM-DD"; else null.
export function parseDay(input: string): string | null {
  const day = input.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return addDays(day, 0) === day ? day : null;
}

export function validateSettings(s: TutorSettings): string | null {
  for (const key of Object.keys(SETTINGS_LIMITS) as NumericSetting[]) {
    const { min, max, label } = SETTINGS_LIMITS[key];
    if (!Number.isInteger(s[key]) || s[key] < min || s[key] > max) return `${label}: מספר שלם בין ${min} ל-${max}`;
  }
  return null;
}

export type SlotInput = {
  day: string;
  now: Date;
  lessonMinutes: number;
  rules: readonly Pick<AvailabilityRule, 'weekday' | 'start_min' | 'end_min'>[];
  timeOff: readonly Pick<TimeOff, 'first_day' | 'last_day'>[];
  busy: readonly BusyRange[];
  settings: Pick<TutorSettings, 'buffer_min' | 'horizon_days' | 'min_notice_hours'>;
};

// Mirrors public.free_slots_at (supabase/migrations/0003_calendar.sql): a slot
// starts every 15 minutes inside a weekly range and ends by its end, is at
// least min_notice_hours after now, lies within horizon_days of today, avoids
// days off, and [start, end + buffer) overlaps no active booking.
export function computeSlots(input: SlotInput): Date[] {
  const { day, now, lessonMinutes, settings } = input;
  const ahead = daysBetween(jerusalemDay(now), day);
  if (ahead < 0 || ahead >= settings.horizon_days) return [];
  if (input.timeOff.some((t) => t.first_day <= day && day <= t.last_day)) return [];
  const earliest = now.getTime() + settings.min_notice_hours * 3_600_000;
  const busy = input.busy
    .filter((b) => !b.status || ACTIVE_STATUSES.includes(b.status))
    .map((b) => [Date.parse(b.start), Date.parse(b.end)] as const);
  const weekday = weekdayOf(day);
  const slots: Date[] = [];
  for (const rule of input.rules) {
    if (rule.weekday !== weekday) continue;
    for (let m = rule.start_min; m + lessonMinutes <= rule.end_min; m += SLOT_STEP_MIN) {
      const start = zonedToUtc(day, m).getTime();
      const blockedUntil = start + (lessonMinutes + settings.buffer_min) * 60_000;
      if (start < earliest) continue;
      if (busy.some(([from, to]) => from < blockedUntil && start < to)) continue;
      slots.push(new Date(start));
    }
  }
  return slots.sort((a, b) => a.getTime() - b.getTime());
}

export type TimeWindow = { from: number; to: number };

// The range of busy times needed to offer slots from now on: up to the end of
// the last bookable day plus the buffer, since a slot ending at 24:00 still
// blocks [24:00, 24:00 + buffer).
export function busyWindow(now: Date, settings: Pick<TutorSettings, 'buffer_min' | 'horizon_days'>): TimeWindow {
  const lastEnd = zonedToUtc(addDays(jerusalemDay(now), settings.horizon_days), 0).getTime();
  return { from: now.getTime(), to: lastEnd + settings.buffer_min * 60_000 };
}

// True when every booking that could block the slot lies in the loaded window.
export function slotCovered(slot: Date, lessonMinutes: number, bufferMin: number, loaded: TimeWindow): boolean {
  const start = slot.getTime();
  return start >= loaded.from && start + (lessonMinutes + bufferMin) * 60_000 <= loaded.to;
}

// Hours [first, last) shown on the week grid: 06-24, widened to fit every
// lesson (migrated v1 lessons may start before 06:00 or run past midnight).
export function gridHours(lessons: readonly { startMin: number; minutes: number }[]): { first: number; last: number } {
  let first = DAY_START_MIN / 60;
  let last = DAY_END_MIN / 60;
  for (const l of lessons) {
    first = Math.min(first, Math.floor(l.startMin / 60));
    last = Math.max(last, Math.ceil((l.startMin + l.minutes) / 60));
  }
  return { first, last };
}

export function canStudentCancel(startsAt: string, cancelWindowHours: number, now: Date): boolean {
  return now.getTime() < Date.parse(startsAt) - cancelWindowHours * 3_600_000;
}

export function canReview(
  booking: { status: BookingStatus; ends_at: string },
  alreadyReviewed: boolean,
  now: Date,
): boolean {
  return booking.status === 'confirmed' && Date.parse(booking.ends_at) < now.getTime() && !alreadyReviewed;
}

// Mean rating rounded to one decimal, or null with no ratings.
export function averageRating(ratings: readonly number[]): number | null {
  if (ratings.length === 0) return null;
  return Math.round((ratings.reduce((sum, r) => sum + r, 0) / ratings.length) * 10) / 10;
}

// The public link to a tutor page; works on static hosting (query param, no dynamic segment).
export function tutorShareUrl(origin: string, baseUrl: string, tutorId: string): string {
  return `${origin}${baseUrl}/tutor?id=${encodeURIComponent(tutorId)}`;
}
