
import {
  tutorQueryFilters,
  type AvailabilityRule,
  type BookingStatus,
  type BusyRange,
  type LessonType,
  type TimeOff,
  type Tutor,
  type TutorContact,
  type TutorFilters,
  type TutorSettings,
  type TutorStatus,
} from './domain';
import { getSupabase } from './supabase';

export type Role = 'student' | 'tutor' | 'admin';

// photo_url is written only by uploadAvatar and removeAvatar.
export type TutorInput = Omit<Tutor, 'id' | 'status' | 'is_demo' | 'price_ils' | 'photo_url' | keyof TutorSettings>;

export type TutorPrivate = {
  tutor_id: string;
  payment_url: string;
};

export type Booking = {
  id: string;
  student_id: string;
  tutor_id: string;
  lesson_type_id: string | null;
  starts_at: string;
  ends_at: string;
  note: string;
  status: BookingStatus;
  created_at: string;
  // The tutor's cancel window when the booking was made; readable even when
  // the tutor is unlisted and `tutors` is null.
  cancel_window_hours: number;
  tutors: ({ display_name: string; photo_url: string | null } & TutorContact) | null;
  lesson_types: { name: string } | null;
};

export type Review = { id: string; rating: number; body: string; created_at: string };

export type BookingResult = { booking_id: string; booking_status: BookingStatus };

const TUTOR_COLUMNS =
  'id, display_name, photo_url, bio, subjects, levels, regions, online, in_person, price_ils, status, is_demo, ' +
  'phone, email, whatsapp, buffer_min, horizon_days, min_notice_hours, cancel_window_hours, auto_confirm';
const BOOKING_COLUMNS =
  'id, student_id, tutor_id, lesson_type_id, starts_at, ends_at, note, status, created_at, cancel_window_hours, ' +
  'tutors(display_name, photo_url, phone, email, whatsapp), lesson_types(name)';

function check<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data as T;
}

export async function sendMagicLink(email: string): Promise<void> {
  const base = process.env.EXPO_BASE_URL ?? '';
  const { error } = await getSupabase().auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${window.location.origin}${base}/` },
  });
  if (error) throw new Error(error.message);
}

export async function getMyRole(userId: string): Promise<Role> {
  const row = check(
    await getSupabase().from('profiles').select('role').eq('id', userId).single<{ role: Role }>(),
  );
  return row.role;
}

export async function getTutor(id: string): Promise<Tutor | null> {
  return check(
    await getSupabase().from('tutors').select(TUTOR_COLUMNS).eq('id', id).maybeSingle<Tutor>(),
  );
}

export async function getTutorPrivate(tutorId: string): Promise<TutorPrivate | null> {
  return check(
    await getSupabase()
      .from('tutor_private')
      .select('tutor_id, payment_url')
      .eq('tutor_id', tutorId)
      .maybeSingle<TutorPrivate>(),
  );
}

export async function listTutorPrivate(tutorIds: string[]): Promise<TutorPrivate[]> {
  if (tutorIds.length === 0) return [];
  return check(
    await getSupabase()
      .from('tutor_private')
      .select('tutor_id, payment_url')
      .in('tutor_id', tutorIds)
      .returns<TutorPrivate[]>(),
  );
}

// Inserts on first save, updates afterwards (column grants forbid upserting the key).
// Existence is checked per table so a half-finished first save can be completed.
export async function saveTutor(
  userId: string,
  tutor: TutorInput,
  priv: Omit<TutorPrivate, 'tutor_id'>,
): Promise<void> {
  const db = getSupabase();
  const [existingTutor, existingPrivate] = await Promise.all([getTutor(userId), getTutorPrivate(userId)]);
  check(
    existingTutor
      ? await db.from('tutors').update(tutor).eq('id', userId)
      : await db.from('tutors').insert({ id: userId, ...tutor }),
  );
  check(
    existingPrivate
      ? await db.from('tutor_private').update(priv).eq('tutor_id', userId)
      : await db.from('tutor_private').insert({ tutor_id: userId, ...priv }),
  );
}

// One fixed object per tutor, so replacing a photo leaves no orphans; the ?v=
// suffix makes the new photo a new URL for every cache.
const AVATARS = 'avatars';
const avatarPath = (userId: string) => `${userId}/avatar.jpg`;

// Uploads the JPEG and points the tutor's photo_url at it; returns the URL.
export async function uploadAvatar(userId: string, jpeg: Blob): Promise<string> {
  const bucket = getSupabase().storage.from(AVATARS);
  check(await bucket.upload(avatarPath(userId), jpeg, { contentType: 'image/jpeg', upsert: true, cacheControl: '3600' }));
  const url = `${bucket.getPublicUrl(avatarPath(userId)).data.publicUrl}?v=${Date.now().toString(36)}`;
  check(await getSupabase().from('tutors').update({ photo_url: url }).eq('id', userId));
  return url;
}

// Clears photo_url first, so a failed delete never leaves a broken link.
export async function removeAvatar(userId: string): Promise<void> {
  check(await getSupabase().from('tutors').update({ photo_url: null }).eq('id', userId));
  check(await getSupabase().storage.from(AVATARS).remove([avatarPath(userId)]));
}

const PAGE_SIZE = 1000;

// Filters on the server and pages until an empty page (see listBookings);
// id breaks created_at ties so the order is stable across pages. `ids`
// restricts the result to those tutors (e.g. the ones available on a day).
export async function listApprovedTutors(
  filters: TutorFilters,
  signal: AbortSignal,
  ids?: string[],
): Promise<Tutor[]> {
  if (ids?.length === 0) return [];
  const all: Tutor[] = [];
  const clauses = tutorQueryFilters(filters);
  for (;;) {
    signal.throwIfAborted();
    let query = getSupabase().from('tutors').select(TUTOR_COLUMNS).eq('status', 'approved');
    for (const f of clauses) query = query.filter(f.column, f.operator, f.value);
    if (ids) query = query.in('id', ids);
    const page = check(
      await query
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(all.length, all.length + PAGE_SIZE - 1)
        .abortSignal(signal)
        .returns<Tutor[]>(),
    );
    if (page.length === 0) return all;
    all.push(...page);
  }
}

// Pages until an empty page, so a server row cap below PAGE_SIZE cannot truncate
// the list; id breaks starts_at ties to keep the order stable across pages.
export async function listBookings(filter: { studentId?: string; tutorId?: string }): Promise<Booking[]> {
  const all: Booking[] = [];
  for (;;) {
    let query = getSupabase().from('bookings').select(BOOKING_COLUMNS);
    if (filter.studentId) query = query.eq('student_id', filter.studentId);
    if (filter.tutorId) query = query.eq('tutor_id', filter.tutorId);
    const page = check(
      await query
        .order('starts_at', { ascending: true })
        .order('id', { ascending: true })
        .range(all.length, all.length + PAGE_SIZE - 1)
        .returns<Booking[]>(),
    );
    if (page.length === 0) return all;
    all.push(...page);
  }
}

// One booking, if the caller may see it (its student, its tutor or an admin).
export async function getBooking(id: string): Promise<Booking | null> {
  return check(await getSupabase().from('bookings').select(BOOKING_COLUMNS).eq('id', id).maybeSingle<Booking>());
}

export async function setBookingStatus(id: string, status: BookingStatus): Promise<void> {
  check(await getSupabase().rpc('set_booking_status', { p_booking: id, p_status: status }));
}

// Calendar -------------------------------------------------------------------

export type Calendar = { lessonTypes: LessonType[]; rules: AvailabilityRule[]; timeOff: TimeOff[] };

export async function getCalendar(tutorId: string): Promise<Calendar> {
  const db = getSupabase();
  const [lessonTypes, rules, timeOff] = await Promise.all([
    db
      .from('lesson_types')
      .select('id, tutor_id, name, minutes, price_ils')
      .eq('tutor_id', tutorId)
      .order('minutes')
      .order('id')
      .returns<LessonType[]>(),
    db
      .from('availability_rules')
      .select('id, tutor_id, weekday, start_min, end_min')
      .eq('tutor_id', tutorId)
      .order('weekday')
      .order('start_min')
      .returns<AvailabilityRule[]>(),
    db
      .from('time_off')
      .select('id, tutor_id, first_day, last_day')
      .eq('tutor_id', tutorId)
      .order('first_day')
      .returns<TimeOff[]>(),
  ]);
  return { lessonTypes: check(lessonTypes), rules: check(rules), timeOff: check(timeOff) };
}

export async function getLessonType(id: string): Promise<LessonType | null> {
  return check(
    await getSupabase()
      .from('lesson_types')
      .select('id, tutor_id, name, minutes, price_ils')
      .eq('id', id)
      .maybeSingle<LessonType>(),
  );
}

export async function addLessonType(input: Omit<LessonType, 'id'>): Promise<void> {
  check(await getSupabase().from('lesson_types').insert(input));
}

export async function updateLessonType(id: string, patch: Pick<LessonType, 'name' | 'minutes' | 'price_ils'>): Promise<void> {
  check(await getSupabase().from('lesson_types').update(patch).eq('id', id));
}

export async function deleteLessonType(id: string): Promise<void> {
  check(await getSupabase().from('lesson_types').delete().eq('id', id));
}

export async function addRule(input: Omit<AvailabilityRule, 'id'>): Promise<void> {
  check(await getSupabase().from('availability_rules').insert(input));
}

export async function updateRule(id: string, patch: Pick<AvailabilityRule, 'weekday' | 'start_min' | 'end_min'>): Promise<void> {
  check(await getSupabase().from('availability_rules').update(patch).eq('id', id));
}

export async function deleteRule(id: string): Promise<void> {
  check(await getSupabase().from('availability_rules').delete().eq('id', id));
}

export async function addTimeOff(input: Omit<TimeOff, 'id'>): Promise<void> {
  check(await getSupabase().from('time_off').insert(input));
}

export async function updateTimeOff(id: string, patch: Pick<TimeOff, 'first_day' | 'last_day'>): Promise<void> {
  check(await getSupabase().from('time_off').update(patch).eq('id', id));
}

export async function deleteTimeOff(id: string): Promise<void> {
  check(await getSupabase().from('time_off').delete().eq('id', id));
}

export async function saveSettings(tutorId: string, settings: TutorSettings): Promise<void> {
  check(await getSupabase().from('tutors').update(settings).eq('id', tutorId));
}

// Blocked ranges of the tutor's active bookings between two instants. Pages
// until an empty page so the API row cap cannot hide busy time; active ranges
// never overlap, so busy_from alone gives a stable order.
export async function getBusy(tutorId: string, from: Date, to: Date): Promise<BusyRange[]> {
  const all: BusyRange[] = [];
  for (;;) {
    const page = check<{ busy_from: string; busy_to: string }[]>(
      await getSupabase()
        .rpc('tutor_busy', { p_tutor: tutorId, p_from: from.toISOString(), p_to: to.toISOString() })
        .order('busy_from', { ascending: true })
        .range(all.length, all.length + PAGE_SIZE - 1),
    );
    if (page.length === 0) return all;
    all.push(...page.map((r) => ({ start: r.busy_from, end: r.busy_to })));
  }
}

export async function bookSlot(lessonTypeId: string, startsAt: string, note: string): Promise<BookingResult> {
  return check(
    await getSupabase()
      .rpc('book_slot', { p_lesson_type: lessonTypeId, p_starts_at: startsAt, p_note: note.trim() })
      .single<BookingResult>(),
  );
}

export async function rescheduleBooking(bookingId: string, startsAt: string): Promise<BookingResult> {
  return check(
    await getSupabase()
      .rpc('reschedule_booking', { p_booking: bookingId, p_starts_at: startsAt })
      .single<BookingResult>(),
  );
}

// IDs of approved tutors with at least one free slot on the day ("YYYY-MM-DD").
export async function availableOn(day: string, signal: AbortSignal): Promise<string[]> {
  return check<string[]>(await getSupabase().rpc('tutors_available_on', { p_day: day }).abortSignal(signal));
}

// Reviews ----------------------------------------------------------------------

export async function listReviews(tutorId: string): Promise<Review[]> {
  return check(
    await getSupabase()
      .from('reviews')
      .select('id, rating, body, created_at')
      .eq('tutor_id', tutorId)
      .order('created_at', { ascending: false })
      .returns<Review[]>(),
  );
}

export async function listReviewedTutorIds(): Promise<string[]> {
  return check<string[]>(await getSupabase().rpc('my_reviewed_tutors'));
}

export async function addReview(input: {
  tutorId: string;
  studentId: string;
  rating: number;
  body: string;
}): Promise<void> {
  check(
    await getSupabase().from('reviews').insert({
      tutor_id: input.tutorId,
      student_id: input.studentId,
      rating: input.rating,
      body: input.body.trim(),
    }),
  );
}

export async function listPendingTutors(): Promise<Tutor[]> {
  return check(
    await getSupabase()
      .from('tutors')
      .select(TUTOR_COLUMNS)
      .eq('status', 'pending')
      .order('created_at', { ascending: true })
      .returns<Tutor[]>(),
  );
}

export async function adminSetTutorStatus(tutorId: string, status: TutorStatus): Promise<void> {
  check(
    await getSupabase().rpc('admin_set_tutor_status', { p_tutor_id: tutorId, p_status: status }),
  );
}
