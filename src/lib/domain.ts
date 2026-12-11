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

// Payment links must be https on one of these domains or their subdomains.
export const PAYMENT_HOSTS = ['payboxapp.com', 'bit.co.il', 'bitpay.co.il'] as const;

export const NOTE_MAX = 500;

export type Region = (typeof REGIONS)[number];
export type Level = (typeof LEVELS)[number];
export type Subject = (typeof SUBJECTS)[number];
export type TutorStatus = 'pending' | 'approved' | 'rejected';
export type BookingStatus = 'requested' | 'accepted' | 'declined';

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
  price_ils: number;
  status: TutorStatus;
  is_demo: boolean;
};

export type TutorFilters = {
  region?: string;
  level?: string;
  subject?: string;
  mode?: 'online' | 'in_person';
  maxPrice?: number;
};

export function filterTutors<T extends Tutor>(tutors: readonly T[], f: TutorFilters): T[] {
  return tutors.filter(
    (t) =>
      (!f.region || t.regions.includes(f.region)) &&
      (!f.level || t.levels.includes(f.level)) &&
      (!f.subject || t.subjects.includes(f.subject)) &&
      (f.mode !== 'online' || t.online) &&
      (f.mode !== 'in_person' || t.in_person) &&
      (f.maxPrice === undefined || t.price_ils <= f.maxPrice),
  );
}

// Parses "YYYY-MM-DD" + "HH:MM" as local time. Returns null for invalid input.
export function parseDateTime(date: string, time: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  const t = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!d || !t) return null;
  const [y, mo, da, h, mi] = [d[1], d[2], d[3], t[1], t[2]].map(Number);
  const result = new Date(y, mo - 1, da, h, mi);
  const roundTrips =
    result.getFullYear() === y &&
    result.getMonth() === mo - 1 &&
    result.getDate() === da &&
    result.getHours() === h &&
    result.getMinutes() === mi;
  return roundTrips ? result : null;
}

// Returns a Hebrew error message, or null when the booking is valid.
export function validateBooking(
  input: { startsAt: Date | null; note: string },
  now: Date = new Date(),
): string | null {
  if (!input.startsAt) return 'יש להזין תאריך ושעה תקינים';
  if (input.startsAt.getTime() <= now.getTime()) return 'יש לבחור מועד עתידי';
  const note = input.note.trim();
  if (note.length < 1) return 'יש לכתוב הודעה קצרה';
  if (note.length > NOTE_MAX) return `ההודעה ארוכה מדי (עד ${NOTE_MAX} תווים)`;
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

const TRANSITIONS: Record<BookingStatus, readonly BookingStatus[]> = {
  requested: ['accepted', 'declined'],
  accepted: [],
  declined: [],
};

export function canTransition(from: string, to: string): boolean {
  if (!Object.hasOwn(TRANSITIONS, from)) return false;
  return TRANSITIONS[from as BookingStatus].includes(to as BookingStatus);
}
