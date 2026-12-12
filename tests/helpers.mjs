// Throwaway users for RLS tests and screenshots. Every user made here is
// registered and removed by cleanup(), avatar first; deleting the auth user
// cascades to all of its rows.
import { randomUUID } from 'node:crypto';

import { adminClient, anonClient, signInAs } from '../scripts/lib/supabase-admin.mjs';

export { adminClient, anonClient };

const admin = adminClient();
const created = new Set();

export const DEFAULT_TUTOR = {
  display_name: 'מורה בדיקה',
  bio: 'נוצר אוטומטית',
  subjects: ['מתמטיקה'],
  levels: ['בגרויות'],
  regions: ['מרכז'],
  online: true,
  in_person: false,
};

export const TUTOR_PRIVATE = { payment_url: 'https://payboxapp.com/test' };

// role: 'student' | 'tutor' | 'admin'. Tutors sign up through their own
// client (so they start pending) and get no private data yet.
export async function makeUser(role, tutorFields = {}) {
  const email = `test-${role}-${randomUUID()}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (error) throw error;
  const id = data.user.id;
  created.add(id);

  if (role === 'admin') {
    const { error: roleError } = await admin.from('profiles').update({ role: 'admin' }).eq('id', id);
    if (roleError) throw roleError;
  }
  const { client, session } = await signInAs(admin, email);
  if (role === 'tutor') {
    const { error: tutorError } = await client
      .from('tutors')
      .insert({ id, ...DEFAULT_TUTOR, ...tutorFields });
    if (tutorError) throw tutorError;
  }
  return { id, email, client, session };
}

// Creates users concurrently but waits for every attempt to settle before
// throwing, so cleanup() never runs while a creation is still in flight.
// specs: array of makeUser argument lists, e.g. [['admin'], ['tutor', {...}]].
export async function makeUsers(specs) {
  const results = await Promise.allSettled(specs.map((args) => makeUser(...args)));
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
  return results.map((r) => r.value);
}

export function createdUserIds() {
  return [...created];
}

export async function cleanup() {
  const failures = [];
  for (const id of created) {
    const { error: storageError } = await admin.storage.from('avatars').remove([`${id}/avatar.jpg`]);
    if (storageError) {
      failures.push(`${id} avatar: ${storageError.message}`);
      continue;
    }
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error && error.status !== 404) failures.push(`${id}: ${error.message}`);
    else created.delete(id);
  }
  if (failures.length) throw new Error(`Failed to delete test users:\n${failures.join('\n')}`);
}

function assertOk({ error }, what) {
  if (error) throw new Error(`${what}: ${error.message}`);
}

// An approved tutor with a payment link and a calendar. Settings, lesson types,
// weekly ranges and days off are written by the tutor's own client (through
// RLS and column grants); only the approval uses the service role.
// rules: [{ weekday, start_min, end_min }], timeOff: [{ first_day, last_day }].
export async function makeApprovedTutor({
  rules = [],
  settings = {},
  lessonTypes = [{ name: 'שיעור', minutes: 60, price_ils: 120 }],
  timeOff = [],
} = {}) {
  const tutor = await makeUser('tutor');
  const { id, client } = tutor;
  assertOk(await client.from('tutor_private').insert({ tutor_id: id, ...TUTOR_PRIVATE }), 'tutor_private');
  assertOk(await admin.from('tutors').update({ status: 'approved' }).eq('id', id), 'approve');
  if (Object.keys(settings).length) assertOk(await client.from('tutors').update(settings).eq('id', id), 'settings');
  const types = await client
    .from('lesson_types')
    .insert(lessonTypes.map((t) => ({ tutor_id: id, ...t })))
    .select('id, minutes');
  assertOk(types, 'lesson_types');
  if (rules.length) {
    assertOk(await client.from('availability_rules').insert(rules.map((r) => ({ tutor_id: id, ...r }))), 'rules');
  }
  if (timeOff.length) {
    assertOk(await client.from('time_off').insert(timeOff.map((t) => ({ tutor_id: id, ...t }))), 'time_off');
  }
  return { ...tutor, lessonTypes: types.data };
}
