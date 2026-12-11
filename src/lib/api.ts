
import { tutorQueryFilters, type BookingStatus, type Tutor, type TutorFilters, type TutorStatus } from './domain';
import { getSupabase } from './supabase';

export type Role = 'student' | 'tutor' | 'admin';

export type TutorInput = Omit<Tutor, 'id' | 'status' | 'is_demo'>;

export type TutorPrivate = {
  tutor_id: string;
  payment_url: string;
  phone: string | null;
  email: string | null;
};

export type Booking = {
  id: string;
  student_id: string;
  tutor_id: string;
  starts_at: string;
  note: string;
  status: BookingStatus;
  created_at: string;
  tutors: { display_name: string } | null;
};

const TUTOR_COLUMNS =
  'id, display_name, photo_url, bio, subjects, levels, regions, online, in_person, price_ils, status, is_demo';
const BOOKING_COLUMNS =
  'id, student_id, tutor_id, starts_at, note, status, created_at, tutors(display_name)';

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
      .select('tutor_id, payment_url, phone, email')
      .eq('tutor_id', tutorId)
      .maybeSingle<TutorPrivate>(),
  );
}

export async function listTutorPrivate(tutorIds: string[]): Promise<TutorPrivate[]> {
  if (tutorIds.length === 0) return [];
  return check(
    await getSupabase()
      .from('tutor_private')
      .select('tutor_id, payment_url, phone, email')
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

export async function createBooking(input: {
  studentId: string;
  tutorId: string;
  startsAt: Date;
  note: string;
}): Promise<void> {
  check(
    await getSupabase().from('bookings').insert({
      student_id: input.studentId,
      tutor_id: input.tutorId,
      starts_at: input.startsAt.toISOString(),
      note: input.note.trim(),
    }),
  );
}

const PAGE_SIZE = 1000;

// Filters on the server and pages until an empty page (see listBookings);
// id breaks created_at ties so the order is stable across pages.
export async function listApprovedTutors(filters: TutorFilters, signal: AbortSignal): Promise<Tutor[]> {
  const all: Tutor[] = [];
  const clauses = tutorQueryFilters(filters);
  for (;;) {
    signal.throwIfAborted();
    let query = getSupabase().from('tutors').select(TUTOR_COLUMNS).eq('status', 'approved');
    for (const f of clauses) query = query.filter(f.column, f.operator, f.value);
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

export async function setBookingStatus(id: string, status: BookingStatus): Promise<void> {
  const rows = check(await getSupabase().from('bookings').update({ status }).eq('id', id).select('id'));
  if (rows.length === 0) throw new Error('booking not found or not allowed');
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
