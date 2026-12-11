// Throwaway users for RLS tests and screenshots. Every user made here is
// registered and removed by cleanup(); deleting the auth user cascades to all
// of its rows.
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
  price_ils: 120,
};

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
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error && error.status !== 404) failures.push(`${id}: ${error.message}`);
    else created.delete(id);
  }
  if (failures.length) throw new Error(`Failed to delete test users:\n${failures.join('\n')}`);
}
