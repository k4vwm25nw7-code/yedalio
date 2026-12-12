// RLS and booking tests against the LIVE Supabase project. Requires the
// service role key file and SUPABASE_ACCESS_TOKEN (for the pg_tables check).
// All throwaway users (and their avatars) are deleted in after(), even when a
// test fails; deleting them cascades to their tutors, calendars, bookings and
// reviews.
import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';

import {
  addDays,
  computeSlots,
  jerusalemDay,
  MUSIC_SUBJECTS,
  pgArrayLiteral,
  SUBJECTS,
  zonedToUtc,
} from '../../src/lib/domain.ts';
import {
  adminClient,
  anonClient,
  cleanup,
  createdUserIds,
  makeApprovedTutor,
  makeUser,
  makeUsers,
  TUTOR_PRIVATE as PRIVATE,
} from '../helpers.mjs';
import { SUPABASE_URL } from '../../scripts/lib/supabase-admin.mjs';

const REF = process.env.SUPABASE_PROJECT_REF ?? 'splafkvueovbfavyllfd';
const admin = adminClient();
const anon = anonClient();
const HOUR = 3600 * 1000;

async function managementQuery(query) {
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  assert.ok(token, 'SUPABASE_ACCESS_TOKEN must be set');
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  assert.equal(res.status, 201, `management query failed with HTTP ${res.status}`);
  return res.json();
}

// A denied read is either a privilege error or zero rows; both hide the data.
function assertHidden({ data, error }) {
  if (error) return;
  assert.deepEqual(data, []);
}

// Israel wall-clock time -> ISO instant.
const today = jerusalemDay(new Date());
const at = (day, hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return zonedToUtc(day, h * 60 + m).toISOString();
};
const toMin = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
const everyDay = (...ranges) =>
  [0, 1, 2, 3, 4, 5, 6].flatMap((weekday) =>
    ranges.map(([from, to]) => ({ weekday, start_min: toMin(from), end_min: toMin(to) })),
  );

const D = addDays(today, 5); // main booking day for tutor A
const DAY_OFF = addDays(today, 6); // tutor A's day off
const D_REVEAL = addDays(today, 7);
const E = addDays(today, 3); // one-slot tutor: fully booked
const E_DAY_OFF = addDays(today, 5); // one-slot tutor: day off

const book = (user, lessonType, startsAt, note = '') =>
  user.client.rpc('book_slot', { p_lesson_type: lessonType, p_starts_at: startsAt, p_note: note }).single();
const setStatus = (user, id, status) => user.client.rpc('set_booking_status', { p_booking: id, p_status: status });
const reschedule = (user, id, startsAt) =>
  user.client.rpc('reschedule_booking', { p_booking: id, p_starts_at: startsAt }).single();

function assertBooked(result, status) {
  assert.ifError(result.error);
  assert.equal(result.data.booking_status, status);
  return result.data.booking_id;
}

function assertNotBooked(result, label) {
  assert.ok(result.error, `${label}: should be rejected`);
  assert.ok(
    result.error.code === '23P01' || /not available|not approved|only students|own tutor/.test(result.error.message),
    `${label}: unexpected error ${result.error.code} ${result.error.message}`,
  );
}

async function bookingStatus(id) {
  const { data, error } = await admin.from('bookings').select('status').eq('id', id).single();
  assert.ifError(error);
  return data.status;
}

// Inserts a booking fixture as service_role (bypasses the RPC rules; past rows allowed).
async function fixtureBooking({ tutorId, studentId, startsAt, minutes = 60, status }) {
  const endsAt = new Date(Date.parse(startsAt) + minutes * 60_000).toISOString();
  const { data, error } = await admin
    .from('bookings')
    .insert({
      tutor_id: tutorId,
      student_id: studentId,
      starts_at: startsAt,
      ends_at: endsAt,
      blocked: `[${startsAt},${endsAt})`,
      note: '',
      status,
    })
    .select('id')
    .single();
  assert.ifError(error);
  return data.id;
}

async function demoSnapshot() {
  const { data, error } = await admin
    .from('tutors')
    .select('id, price_ils, buffer_min, lesson_types(count), availability_rules(count), time_off(count), bookings(count)')
    .eq('is_demo', true)
    .order('id');
  assert.ifError(error);
  return data;
}

// v1 users: tutor1/tutor3 approved without a calendar, tutor2 pending,
// tutor4 pending with valid private data so only the admin check can stop it.
let adm, studentA, studentB, studentC, studentR, tutor1, tutor2, tutor3, tutor4;
// Calendar tutors: A (manual, buffer 15, day off), B (auto-confirm, 72h notice),
// P (pending), S (approved, later demoted to student), O (one slot per day),
// DST (fixed calendar with no days off or bookings, for the fixed-date parity test).
let tutorA, tutorB, tutorP, tutorS, tutorO, tutorDST;
let demoBefore;

before(async () => {
  demoBefore = await demoSnapshot();
  [adm, studentA, studentB, studentC, studentR, tutor1, tutor2, tutor3, tutor4] = await makeUsers([
    ['admin'],
    ['student'],
    ['student'],
    ['student'],
    ['student'],
    ['tutor'],
    ['tutor'],
    ['tutor'],
    ['tutor'],
  ]);
  const settled = await Promise.allSettled([
    makeApprovedTutor({
      rules: everyDay(['08:00', '12:00'], ['14:00', '20:00']),
      settings: { buffer_min: 15, horizon_days: 30, min_notice_hours: 12, cancel_window_hours: 24 },
      timeOff: [{ first_day: DAY_OFF, last_day: DAY_OFF }],
    }),
    makeApprovedTutor({
      rules: everyDay(['08:00', '20:00']),
      settings: { auto_confirm: true, min_notice_hours: 72 },
    }),
    makeApprovedTutor({
      rules: everyDay(['08:00', '20:00']),
      timeOff: [{ first_day: addDays(today, 25), last_day: addDays(today, 25) }],
    }),
    makeApprovedTutor({
      rules: everyDay(['10:00', '11:00']),
      settings: { min_notice_hours: 0 },
      timeOff: [{ first_day: E_DAY_OFF, last_day: E_DAY_OFF }],
    }),
    makeApprovedTutor({
      rules: everyDay(['08:00', '12:00'], ['14:00', '20:00']),
      settings: { buffer_min: 15, horizon_days: 30, min_notice_hours: 12 },
    }),
  ]);
  const failed = settled.find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
  [tutorA, tutorB, tutorS, tutorO, tutorDST] = settled.map((r) => r.value);

  // Pending tutor with a calendar.
  tutorP = await makeUser('tutor');
  const { data: pType, error: pTypeError } = await tutorP.client
    .from('lesson_types')
    .insert({ tutor_id: tutorP.id, name: 'שיעור', minutes: 60, price_ils: 100 })
    .select('id')
    .single();
  assert.ifError(pTypeError);
  tutorP.lessonTypes = [pType];
  const { error: pRuleError } = await tutorP.client
    .from('availability_rules')
    .insert(everyDay(['08:00', '20:00']).map((r) => ({ tutor_id: tutorP.id, ...r })));
  assert.ifError(pRuleError);

  const { error: pendingPrivateError } = await tutor4.client
    .from('tutor_private')
    .insert({ tutor_id: tutor4.id, ...PRIVATE });
  assert.ifError(pendingPrivateError);
  for (const t of [tutor1, tutor3]) {
    const { error } = await t.client.from('tutor_private').insert({ tutor_id: t.id, ...PRIVATE });
    assert.ifError(error);
    const { error: rpcError } = await adm.client.rpc('admin_set_tutor_status', {
      p_tutor_id: t.id,
      p_status: 'approved',
    });
    assert.ifError(rpcError);
  }
});

after(async () => {
  const ids = createdUserIds();
  await cleanup();
  for (const id of ids) {
    const { data } = await admin.auth.admin.getUserById(id);
    assert.equal(data?.user ?? null, null, `user ${id} still exists`);
  }
  const { count } = await admin.from('bookings').select('id', { count: 'exact', head: true }).in('student_id', ids);
  assert.equal(count, 0, 'throwaway bookings remain');
  assert.deepEqual(await demoSnapshot(), demoBefore, 'demo tutors changed');
  for (const id of ids) {
    const { data, error } = await admin.storage.from('avatars').list(id);
    assert.ifError(error);
    assert.deepEqual(data, [], `avatar of ${id} still exists`);
  }
});

describe('schema', () => {
  it('4a: RLS is enabled on every public table, including the calendar tables and reviews', async () => {
    const rows = await managementQuery("select tablename, rowsecurity from pg_tables where schemaname = 'public'");
    const names = rows.map((r) => r.tablename);
    for (const t of ['profiles', 'tutors', 'tutor_private', 'bookings', 'lesson_types', 'availability_rules', 'time_off', 'reviews']) {
      assert.ok(names.includes(t), `${t} missing`);
    }
    for (const r of rows) assert.equal(r.rowsecurity, true, `${r.tablename} has RLS off`);
  });

  it('7k: a student profile exists right after admin.createUser', async () => {
    const { data, error } = await admin.from('profiles').select('role').eq('id', studentA.id).single();
    assert.ifError(error);
    assert.equal(data.role, 'student');
  });

  it('becoming a tutor sets role tutor and status pending', async () => {
    const { data } = await admin.from('profiles').select('role').eq('id', tutor2.id).single();
    assert.equal(data.role, 'tutor');
    const { data: t } = await admin.from('tutors').select('status, is_demo').eq('id', tutor2.id).single();
    assert.deepEqual(t, { status: 'pending', is_demo: false });
  });

  it('tutors.price_ils follows the cheapest lesson type', async () => {
    const { error } = await tutorA.client
      .from('lesson_types')
      .insert({ tutor_id: tutorA.id, name: 'זול', minutes: 30, price_ils: 70 });
    assert.ifError(error);
    const { data } = await anon.from('tutors').select('price_ils').eq('id', tutorA.id).single();
    assert.equal(data.price_ils, 70);
    const del = await tutorA.client.from('lesson_types').delete().eq('tutor_id', tutorA.id).eq('minutes', 30);
    assert.ifError(del.error);
    const { data: after } = await anon.from('tutors').select('price_ils').eq('id', tutorA.id).single();
    assert.equal(after.price_ils, 120);
  });

  it('lesson types accept the v1 price range (above ₪100,000)', async () => {
    const ins = await tutorA.client
      .from('lesson_types')
      .insert({ tutor_id: tutorA.id, name: 'יקר', minutes: 45, price_ils: 150000 })
      .select('id')
      .single();
    assert.ifError(ins.error);
    assert.ifError((await tutorA.client.from('lesson_types').delete().eq('id', ins.data.id)).error);
    assert.equal((await tutorA.client.from('lesson_types').insert({ tutor_id: tutorA.id, name: 'x', minutes: 45, price_ils: 0 })).error?.code, '23514');
  });

  it('concurrent lesson type writes leave price_ils at the true minimum', async () => {
    const prices = [95, 90, 85, 80, 75, 70];
    const results = await Promise.all(
      prices.map((price_ils) =>
        tutorO.client.from('lesson_types').insert({ tutor_id: tutorO.id, name: 'מקביל', minutes: 30, price_ils }),
      ),
    );
    for (const r of results) assert.ifError(r.error);
    const { data } = await admin.from('tutors').select('price_ils').eq('id', tutorO.id).single();
    assert.equal(data.price_ils, 70);
    const del = await Promise.all(
      prices.map((price_ils) =>
        tutorO.client.from('lesson_types').delete().eq('tutor_id', tutorO.id).eq('price_ils', price_ils),
      ),
    );
    for (const r of del) assert.ifError(r.error);
    const { data: after } = await admin.from('tutors').select('price_ils').eq('id', tutorO.id).single();
    assert.equal(after.price_ils, 120);
  });
});

describe('tutor visibility', () => {
  it('7b: anon sees only approved tutors', async () => {
    const { data, error } = await anon.from('tutors').select('id, status');
    assert.ifError(error);
    assert.ok(data.every((t) => t.status === 'approved'));
    const ids = data.map((t) => t.id);
    assert.ok(ids.includes(tutor1.id));
    assert.ok(!ids.includes(tutor2.id));
  });

  it('7b: a pending tutor is hidden from another student, visible to itself and admin', async () => {
    const other = await studentA.client.from('tutors').select('id').eq('id', tutor2.id);
    assert.deepEqual(other.data, []);
    const self = await tutor2.client.from('tutors').select('id').eq('id', tutor2.id);
    assert.equal(self.data.length, 1);
    const byAdmin = await adm.client.from('tutors').select('id').eq('id', tutor2.id);
    assert.equal(byAdmin.data.length, 1);
  });

  it('7c: anon and students cannot read tutor_private or others’ profiles', async () => {
    assertHidden(await anon.from('tutor_private').select('*'));
    assertHidden(await anon.from('profiles').select('*'));
    assertHidden(await studentA.client.from('tutor_private').select('*'));
    const { data, error } = await studentA.client.from('profiles').select('id');
    assert.ifError(error);
    assert.deepEqual(
      data.map((p) => p.id),
      [studentA.id],
    );
  });
});

describe('privilege escalation', () => {
  it('7d: a tutor cannot set its own status, is_demo or price', async () => {
    for (const patch of [{ status: 'approved' }, { is_demo: true }, { price_ils: 1 }]) {
      const { error } = await tutor2.client.from('tutors').update(patch).eq('id', tutor2.id);
      assert.equal(error?.code, '42501', JSON.stringify(patch));
    }
    const { data } = await admin.from('tutors').select('status, is_demo').eq('id', tutor2.id).single();
    assert.deepEqual(data, { status: 'pending', is_demo: false });
  });

  it('7d: a new tutor cannot insert itself as approved', async () => {
    const { error } = await studentB.client.from('tutors').insert({
      id: studentB.id,
      display_name: 'x',
      status: 'approved',
    });
    assert.equal(error?.code, '42501');
  });

  it('7d: users cannot change their own role', async () => {
    for (const user of [tutor1, studentA]) {
      const { error } = await user.client.from('profiles').update({ role: 'admin' }).eq('id', user.id);
      assert.equal(error?.code, '42501');
    }
    const { data } = await admin.from('profiles').select('id, role').in('id', [tutor1.id, studentA.id]);
    assert.deepEqual(Object.fromEntries(data.map((p) => [p.id, p.role])), {
      [tutor1.id]: 'tutor',
      [studentA.id]: 'student',
    });
  });

  it('7e: non-admins cannot call the admin RPCs', async () => {
    const anonStatus = await anon.rpc('admin_set_tutor_status', { p_tutor_id: tutor4.id, p_status: 'approved' });
    assert.ok(anonStatus.error, 'anon admin_set_tutor_status should fail');
    const anonRole = await anon.rpc('admin_set_role', { p_user_id: studentA.id, p_role: 'admin' });
    assert.ok(anonRole.error, 'anon admin_set_role should fail');
    // tutor4 has valid private data, so 42501 here can only come from is_admin().
    for (const user of [studentA, tutor1, tutor4]) {
      const status = await user.client.rpc('admin_set_tutor_status', { p_tutor_id: tutor4.id, p_status: 'approved' });
      assert.equal(status.error?.code, '42501', 'admin_set_tutor_status should be admin only');
      const role = await user.client.rpc('admin_set_role', { p_user_id: studentA.id, p_role: 'admin' });
      assert.equal(role.error?.code, '42501', 'admin_set_role should be admin only');
    }
    const { data } = await admin.from('tutors').select('status').eq('id', tutor4.id).single();
    assert.equal(data.status, 'pending');
  });

  it('only service_role may call free_slots_at; anon cannot call the write RPCs', async () => {
    const args = { p_tutor: tutorA.id, p_lesson_type: tutorA.lessonTypes[0].id, p_day: D, p_now: new Date().toISOString() };
    assert.ok((await anon.rpc('free_slots_at', args)).error, 'anon free_slots_at');
    assert.ok((await studentA.client.rpc('free_slots_at', args)).error, 'authenticated free_slots_at');
    assert.ok((await anon.rpc('book_slot', { p_lesson_type: args.p_lesson_type, p_starts_at: at(D, '08:00') })).error);
    assert.ok((await anon.rpc('my_reviewed_tutors')).error);
  });
});

describe('availability', () => {
  it('4b: anon reads lesson types, weekly hours and days off of approved tutors only', async () => {
    for (const table of ['lesson_types', 'availability_rules', 'time_off']) {
      const approved = await anon.from(table).select('id').eq('tutor_id', tutorA.id);
      assert.ifError(approved.error);
      assert.ok(approved.data.length > 0, `${table}: approved tutor rows visible`);
    }
    for (const table of ['lesson_types', 'availability_rules']) {
      const pending = await anon.from(table).select('id').eq('tutor_id', tutorP.id);
      assert.deepEqual(pending.data, [], `${table}: pending tutor rows hidden`);
      const byStudent = await studentA.client.from(table).select('id').eq('tutor_id', tutorP.id);
      assert.deepEqual(byStudent.data, [], `${table}: pending tutor rows hidden from students`);
      const own = await tutorP.client.from(table).select('id').eq('tutor_id', tutorP.id);
      assert.ok(own.data.length > 0, `${table}: the pending tutor sees its own rows`);
    }
  });

  it('4c: another tutor cannot insert, update or delete tutor A’s calendar or settings', async () => {
    const inserts = {
      lesson_types: { tutor_id: tutorA.id, name: 'x', minutes: 60, price_ils: 1 },
      availability_rules: { tutor_id: tutorA.id, weekday: 6, start_min: 1320, end_min: 1380 },
      time_off: { tutor_id: tutorA.id, first_day: addDays(today, 20), last_day: addDays(today, 20) },
    };
    const updates = {
      lesson_types: { price_ils: 1 },
      availability_rules: { end_min: 1440 },
      time_off: { last_day: addDays(today, 40) },
    };
    const before = await admin.from('tutors').select('*, lesson_types(*), availability_rules(*), time_off(*)').eq('id', tutorA.id).single();
    for (const user of [tutorB, studentA]) {
      for (const [table, row] of Object.entries(inserts)) {
        const { error } = await user.client.from(table).insert(row);
        assert.equal(error?.code, '42501', `${table} insert`);
        const upd = await user.client.from(table).update(updates[table]).eq('tutor_id', tutorA.id).select('id');
        assert.deepEqual(upd.data ?? [], [], `${table} update`);
        const del = await user.client.from(table).delete().eq('tutor_id', tutorA.id).select('id');
        assert.deepEqual(del.data ?? [], [], `${table} delete`);
      }
      const settings = await user.client.from('tutors').update({ buffer_min: 0, auto_confirm: true }).eq('id', tutorA.id).select('id');
      assert.deepEqual(settings.data ?? [], [], 'settings update');
    }
    const after = await admin.from('tutors').select('*, lesson_types(*), availability_rules(*), time_off(*)').eq('id', tutorA.id).single();
    assert.deepEqual(after.data, before.data);
  });

  it('4c: a student cannot create calendar rows even for its own id', async () => {
    const { error } = await studentA.client
      .from('lesson_types')
      .insert({ tutor_id: studentA.id, name: 'x', minutes: 60, price_ils: 1 });
    assert.ok(error, 'a student has no tutor row to attach lesson types to');
  });

  it('weekly ranges on the same day cannot overlap and must stay inside 06:00-24:00 on the grid', async () => {
    const bad = [
      { weekday: 0, start_min: toMin('11:00'), end_min: toMin('13:00') }, // overlaps 08-12
      { weekday: 0, start_min: toMin('05:45'), end_min: toMin('07:00') },
      { weekday: 0, start_min: toMin('12:05'), end_min: toMin('13:00') },
    ];
    for (const r of bad) {
      const { error } = await tutorA.client.from('availability_rules').insert({ tutor_id: tutorA.id, ...r });
      assert.ok(error, JSON.stringify(r));
    }
  });
});

describe('bookings: direct writes', () => {
  it('4d: authenticated users cannot insert or update bookings directly', async () => {
    const row = { student_id: studentA.id, tutor_id: tutorA.id, starts_at: at(D, '08:00'), ends_at: at(D, '09:00'), note: '' };
    for (const user of [studentA, tutorA, adm]) {
      const ins = await user.client.from('bookings').insert(row);
      assert.equal(ins.error?.code, '42501', 'insert');
      const upd = await user.client.from('bookings').update({ status: 'confirmed' }).eq('tutor_id', tutorA.id);
      assert.equal(upd.error?.code, '42501', 'update');
    }
  });
});

let pendingId, adminDeclineId, blockerId;

describe('concurrency', () => {
  it('4e: 10 parallel book_slot calls for one slot give exactly one booking', async () => {
    const lt = tutorA.lessonTypes[0].id;
    const slot = at(D, '09:00');
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => book(i % 2 ? studentA : studentB, lt, slot)),
    );
    const ok = results.filter((r) => !r.error);
    assert.equal(ok.length, 1, 'exactly one success');
    // Losers fail on the exclusion constraint or on the free-slot check, nothing else.
    for (const { error } of results.filter((x) => x.error)) {
      assert.ok(
        error.code === '23P01' || (error.code === '22023' && error.message === 'slot not available'),
        `parallel loser: unexpected error ${error.code} ${error.message}`,
      );
    }
    // Every row at the slot, any status: losers leave no row behind.
    const { data, error } = await admin.from('bookings').select('id, status').eq('tutor_id', tutorA.id).eq('starts_at', slot);
    assert.ifError(error);
    assert.deepEqual(data, [{ id: ok[0].data.booking_id, status: 'pending' }], 'exactly one row');
  });

  it('4e: an overlapping slot and a slot inside the buffer are rejected; the next free one is not', async () => {
    const lt = tutorA.lessonTypes[0].id;
    assertNotBooked(await book(studentA, lt, at(D, '09:15')), 'overlap +15 min');
    assertNotBooked(await book(studentA, lt, at(D, '10:00')), 'inside the 15-minute buffer');
    pendingId = assertBooked(await book(studentA, lt, at(D, '10:15')), 'pending');
  });
});

describe('book_slot', () => {
  it('4f: rejects slots outside weekly hours, on a day off, off the grid, beyond the horizon or inside notice', async () => {
    const lt = tutorA.lessonTypes[0].id;
    const cases = {
      'in the break': at(D, '12:30'),
      'ending after the range': at(D, '11:30'),
      'before opening': at(D, '07:00'),
      'day off': at(DAY_OFF, '09:00'),
      'off the 15-minute grid': at(D, '08:05'),
      'beyond the horizon': at(addDays(today, 35), '09:00'),
      'in the past': at(addDays(today, -1), '09:00'),
    };
    for (const [label, startsAt] of Object.entries(cases)) assertNotBooked(await book(studentC, lt, startsAt), label);
    // tutor B needs 72 hours notice; two days ahead is always inside it.
    assertNotBooked(await book(studentC, tutorB.lessonTypes[0].id, at(addDays(today, 2), '10:00')), 'inside notice');
    const { count } = await admin.from('bookings').select('id', { count: 'exact', head: true }).eq('student_id', studentC.id);
    assert.equal(count, 0);
  });

  it('4f: rejects a pending tutor, a caller who is a tutor, and the caller’s own tutor profile', async () => {
    assertNotBooked(await book(studentC, tutorP.lessonTypes[0].id, at(D, '09:00')), 'pending tutor');
    assertNotBooked(await book(tutor3, tutorA.lessonTypes[0].id, at(D, '16:30')), 'caller is a tutor');
    const demote = await adm.client.rpc('admin_set_role', { p_user_id: tutorS.id, p_role: 'student' });
    assert.ifError(demote.error);
    assertNotBooked(await book(tutorS, tutorS.lessonTypes[0].id, at(D, '09:00')), 'own tutor profile');
    const { count } = await admin.from('bookings').select('id', { count: 'exact', head: true }).eq('tutor_id', tutorS.id);
    assert.equal(count, 0);
  });

  it('4c: a tutor demoted to student cannot change its calendar or booking settings', async () => {
    const snapshot = () =>
      admin.from('tutors').select('*, lesson_types(*), availability_rules(*), time_off(*)').eq('id', tutorS.id).single();
    const before = await snapshot();
    assert.equal(before.data.time_off.length, 1, 'fixture has a day off to update and delete');
    const inserts = {
      lesson_types: { tutor_id: tutorS.id, name: 'x', minutes: 30, price_ils: 1 },
      availability_rules: { tutor_id: tutorS.id, weekday: 6, start_min: 1320, end_min: 1380 },
      time_off: { tutor_id: tutorS.id, first_day: addDays(today, 20), last_day: addDays(today, 20) },
    };
    const updates = {
      lesson_types: { price_ils: 1 },
      availability_rules: { end_min: 1440 },
      time_off: { last_day: addDays(today, 40) },
    };
    for (const [table, row] of Object.entries(inserts)) {
      const { error } = await tutorS.client.from(table).insert(row);
      assert.equal(error?.code, '42501', `${table} insert`);
      const upd = await tutorS.client.from(table).update(updates[table]).eq('tutor_id', tutorS.id).select('id');
      assert.deepEqual(upd.data ?? [], [], `${table} update`);
      const del = await tutorS.client.from(table).delete().eq('tutor_id', tutorS.id).select('id');
      assert.deepEqual(del.data ?? [], [], `${table} delete`);
    }
    const settings = await tutorS.client.from('tutors').update({ buffer_min: 30, auto_confirm: true }).eq('id', tutorS.id).select('id');
    assert.deepEqual(settings.data ?? [], [], 'settings update');
    assert.deepEqual((await snapshot()).data, before.data);
  });

  it('4g: manual confirm gives pending, auto_confirm gives confirmed', async () => {
    assert.equal(await bookingStatus(pendingId), 'pending');
    assertBooked(await book(studentB, tutorB.lessonTypes[0].id, at(D, '10:00')), 'confirmed');
  });

  it('4g: only the tutor or an admin can confirm or decline', async () => {
    const a = await setStatus(studentA, pendingId, 'confirmed');
    assert.equal(a.error?.code, '42501', 'the student cannot confirm');
    const d = await setStatus(studentA, pendingId, 'declined');
    assert.equal(d.error?.code, '42501', 'the student cannot decline');
    for (const user of [studentB, tutor3]) {
      const r = await setStatus(user, pendingId, 'confirmed');
      assert.equal(r.error?.code, 'P0002', 'third parties do not even see it');
    }
    assert.equal(await bookingStatus(pendingId), 'pending');

    adminDeclineId = assertBooked(await book(studentB, tutorA.lessonTypes[0].id, at(D, '14:00')), 'pending');
    assert.ifError((await setStatus(adm, adminDeclineId, 'declined')).error);
    assert.equal(await bookingStatus(adminDeclineId), 'declined');

    const confirmedId = assertBooked(await book(studentA, tutorA.lessonTypes[0].id, at(D, '15:30')), 'pending');
    assert.ifError((await setStatus(tutorA, confirmedId, 'confirmed')).error);
    assert.equal(await bookingStatus(confirmedId), 'confirmed');
    blockerId = confirmedId;
  });

  it('4m: invalid transitions are rejected (declined -> confirmed, confirmed -> declined)', async () => {
    assert.equal((await setStatus(tutorA, adminDeclineId, 'confirmed')).error?.code, '22023');
    assert.equal((await setStatus(tutorA, blockerId, 'declined')).error?.code, '22023');
    assert.equal(await bookingStatus(blockerId), 'confirmed');
  });

  it('4m: a booking is invisible to another student and another tutor', async () => {
    for (const user of [studentB, tutor3]) {
      const { data, error } = await user.client.from('bookings').select('id').eq('id', pendingId);
      assert.ifError(error);
      assert.deepEqual(data, []);
    }
    for (const user of [studentA, tutorA, adm]) {
      const { data } = await user.client.from('bookings').select('id').eq('id', pendingId);
      assert.equal(data.length, 1);
    }
  });

  it('tutor_busy returns blocked ranges only, never who booked', async () => {
    const { data, error } = await anon.rpc('tutor_busy', {
      p_tutor: tutorA.id,
      p_from: at(D, '00:00'),
      p_to: at(addDays(D, 1), '00:00'),
    });
    assert.ifError(error);
    assert.deepEqual(Object.keys(data[0]).sort(), ['busy_from', 'busy_to']);
    // 09:00 winner and 10:15 pending (+15 buffer), 15:30 confirmed; 14:00 was declined.
    assert.deepEqual(
      data.map((r) => [Date.parse(r.busy_from), Date.parse(r.busy_to)]),
      [
        [at(D, '09:00'), at(D, '10:15')],
        [at(D, '10:15'), at(D, '11:30')],
        [at(D, '15:30'), at(D, '16:45')],
      ].map(([a, b]) => [Date.parse(a), Date.parse(b)]),
    );
    const pending = await anon.rpc('tutor_busy', { p_tutor: tutorP.id, p_from: at(D, '00:00'), p_to: at(D, '23:00') });
    assert.deepEqual(pending.data, []);
  });
});

describe('cancel/reschedule', () => {
  it('4h: a student cancels outside the window; the freed slot can be booked again', async () => {
    assert.ifError((await setStatus(studentA, pendingId, 'cancelled')).error);
    assert.equal(await bookingStatus(pendingId), 'cancelled');
    assertBooked(await book(studentB, tutorA.lessonTypes[0].id, at(D, '10:15')), 'pending');
  });

  it('4h: inside the window the student cannot cancel, the tutor can', async () => {
    const soon = new Date(Math.ceil((Date.now() + 2 * HOUR) / (15 * 60_000)) * 15 * 60_000).toISOString();
    const id = await fixtureBooking({ tutorId: tutorA.id, studentId: studentA.id, startsAt: soon, status: 'confirmed' });
    const student = await setStatus(studentA, id, 'cancelled');
    assert.equal(student.error?.code, '42501');
    assert.match(student.error.message, /cancellation window/);
    assert.equal(await bookingStatus(id), 'confirmed');
    assert.ifError((await setStatus(tutorA, id, 'cancelled')).error);
    assert.equal(await bookingStatus(id), 'cancelled');
  });

  it('4h: reschedule is atomic: a taken target keeps the old booking active', async () => {
    assertBooked(await book(studentB, tutorA.lessonTypes[0].id, at(D, '17:00')), 'pending');
    const taken = await reschedule(studentA, blockerId, at(D, '17:00'));
    assertNotBooked(taken, 'taken target');
    assert.equal(await bookingStatus(blockerId), 'confirmed');
  });

  it('4h: reschedule to an overlapping later slot cancels the old booking and books the new one', async () => {
    const moved = await reschedule(studentA, blockerId, at(D, '15:45'));
    const newId = assertBooked(moved, 'pending');
    assert.equal(await bookingStatus(blockerId), 'cancelled');
    const { data } = await admin.from('bookings').select('student_id, starts_at, ends_at').eq('id', newId).single();
    assert.equal(data.student_id, studentA.id);
    assert.equal(Date.parse(data.starts_at), Date.parse(at(D, '15:45')));
    assert.equal(Date.parse(data.ends_at), Date.parse(at(D, '16:45')));
  });

  it('4h: a third party cannot cancel or reschedule', async () => {
    const { data } = await admin
      .from('bookings')
      .select('id')
      .eq('tutor_id', tutorA.id)
      .eq('starts_at', at(D, '15:45'))
      .eq('status', 'pending')
      .single();
    assert.equal((await setStatus(studentC, data.id, 'cancelled')).error?.code, 'P0002');
    assert.ok((await reschedule(tutor3, data.id, at(D, '18:30'))).error);
    assert.equal(await bookingStatus(data.id), 'pending');
  });

  it('4h: rescheduling to the same start is rejected and keeps a confirmed booking confirmed', async () => {
    const { data } = await admin
      .from('bookings')
      .select('id')
      .eq('tutor_id', tutorA.id)
      .eq('starts_at', at(D, '15:45'))
      .eq('status', 'pending')
      .single();
    assert.ifError((await setStatus(tutorA, data.id, 'confirmed')).error);
    for (const user of [studentA, tutorA]) {
      const same = await reschedule(user, data.id, at(D, '15:45'));
      assert.equal(same.error?.code, '22023');
      assert.match(same.error.message, /already at this time/);
    }
    assert.equal(await bookingStatus(data.id), 'confirmed');
    const { count } = await admin
      .from('bookings')
      .select('id', { count: 'exact', head: true })
      .eq('tutor_id', tutorA.id)
      .eq('starts_at', at(D, '15:45'));
    assert.equal(count, 1, 'no new booking row');
  });

  it('a lesson type used by an upcoming booking cannot be deleted; it can be edited in place', async () => {
    const lt = tutorA.lessonTypes[0].id;
    const del = await tutorA.client.from('lesson_types').delete().eq('id', lt);
    assert.equal(del.error?.code, '23503');
    const upd = await tutorA.client.from('lesson_types').update({ name: 'שיעור פרטי' }).eq('id', lt).select('name');
    assert.ifError(upd.error);
    assert.deepEqual(upd.data, [{ name: 'שיעור פרטי' }]);
    const { count } = await admin.from('bookings').select('id', { count: 'exact', head: true }).eq('lesson_type_id', lt);
    assert.ok(count > 0, 'bookings keep their lesson type');
  });
});

describe('cancel window', () => {
  it('a student still sees the booking’s cancel window after the tutor is unlisted, and it is enforced', async () => {
    const [tutor, student] = await Promise.all([
      makeApprovedTutor({ rules: everyDay(['08:00', '20:00']), settings: { min_notice_hours: 0, cancel_window_hours: 48 } }),
      makeUser('student'),
    ]);
    // Tomorrow 18:00 is 18 to 42 hours away: inside a 48-hour window, outside a zero one.
    const id = assertBooked(await book(student, tutor.lessonTypes[0].id, at(addDays(today, 1), '18:00')), 'pending');
    // A later settings change does not move the cutoff of an existing booking.
    assert.ifError((await tutor.client.from('tutors').update({ cancel_window_hours: 0 }).eq('id', tutor.id)).error);
    assert.ifError((await adm.client.rpc('admin_set_tutor_status', { p_tutor_id: tutor.id, p_status: 'rejected' })).error);

    const { data, error } = await student.client
      .from('bookings')
      .select('id, cancel_window_hours, tutors(display_name, cancel_window_hours)')
      .eq('id', id)
      .single();
    assert.ifError(error);
    assert.deepEqual(data, { id, cancel_window_hours: 48, tutors: null }, 'cutoff visible, unlisted profile hidden');
    const late = await setStatus(student, id, 'cancelled');
    assert.equal(late.error?.code, '42501');
    assert.match(late.error.message, /cancellation window/);
    assert.equal(await bookingStatus(id), 'pending');
  });
});

describe('lock order', () => {
  // Booking, rescheduling and lesson type writes all lock the tutor row before
  // the lesson type row, so racing them never deadlocks (40P01).
  const ROUNDS = 12;
  // Six two-hour cells per day from 08:00, starting `base` days ahead.
  const raceSlot = (base, i, shift = 0) =>
    at(addDays(today, base + Math.floor(i / 6)), `${String(8 + (i % 6) * 2 + shift).padStart(2, '0')}:00`);
  const noDeadlock = (r, label) => assert.notEqual(r.error?.code, '40P01', `${label}: deadlock`);
  let racer, raceStudent;

  before(async () => {
    [racer, raceStudent] = await Promise.all([
      makeApprovedTutor({ rules: everyDay(['08:00', '20:00']), settings: { min_notice_hours: 0, buffer_min: 0 } }),
      makeUser('student'),
    ]);
  });

  async function newType(i) {
    const { data, error } = await racer.client
      .from('lesson_types')
      .insert({ tutor_id: racer.id, name: `מרוץ ${i}`, minutes: 60, price_ils: 200 + i })
      .select('id')
      .single();
    assert.ifError(error);
    return data.id;
  }

  it('booking races deleting and editing the same lesson type: no deadlock, one consistent outcome', async () => {
    await Promise.all(
      Array.from({ length: ROUNDS }, async (_, i) => {
        const lt = await newType(i);
        const [booked, edited, deleted] = await Promise.all([
          book(raceStudent, lt, raceSlot(8, i)),
          racer.client.from('lesson_types').update({ price_ils: 300 + i }).eq('id', lt),
          racer.client.from('lesson_types').delete().eq('id', lt).select('id'),
        ]);
        for (const [r, label] of [[booked, 'book'], [edited, 'edit'], [deleted, 'delete']]) noDeadlock(r, `round ${i} ${label}`);
        assert.ifError(edited.error);
        const { data: rows } = await admin.from('bookings').select('id, lesson_type_id').eq('tutor_id', racer.id).eq('starts_at', raceSlot(8, i));
        if (booked.error) {
          assert.ok(
            booked.error.code === 'P0002' || /slot not available/.test(booked.error.message),
            `round ${i}: unexpected booking error ${booked.error.code} ${booked.error.message}`,
          );
          assert.ifError(deleted.error);
          assert.deepEqual(rows, [], `round ${i}: a failed booking leaves no row`);
        } else {
          assert.equal(deleted.error?.code, '23503', `round ${i}: delete must be refused while the booking uses the type`);
          assert.deepEqual(rows, [{ id: booked.data.booking_id, lesson_type_id: lt }]);
        }
      }),
    );
  });

  it('rescheduling races deleting and editing its lesson type: no deadlock, the delete is refused', async () => {
    await Promise.all(
      Array.from({ length: ROUNDS }, async (_, i) => {
        const lt = await newType(100 + i);
        const id = assertBooked(await book(raceStudent, lt, raceSlot(11, i, 1)), 'pending');
        const [moved, edited, deleted] = await Promise.all([
          reschedule(raceStudent, id, raceSlot(11, i)),
          racer.client.from('lesson_types').update({ name: `מרוץ ${i} ערוך` }).eq('id', lt),
          racer.client.from('lesson_types').delete().eq('id', lt).select('id'),
        ]);
        for (const [r, label] of [[moved, 'reschedule'], [edited, 'edit'], [deleted, 'delete']]) noDeadlock(r, `round ${i} ${label}`);
        assert.ifError(edited.error);
        assert.equal(deleted.error?.code, '23503', `round ${i}: delete must be refused`);
        assert.ifError(moved.error);
        const { data } = await admin.from('bookings').select('lesson_type_id, status').eq('id', moved.data.booking_id).single();
        assert.deepEqual(data, { lesson_type_id: lt, status: 'pending' });
      }),
    );
  });
});

describe('reveal', () => {
  const contact = () => studentC.client.from('tutor_private').select('payment_url').eq('tutor_id', tutorA.id);

  it('4i: tutor_private is hidden while pending, visible once confirmed, hidden after cancel or decline', async () => {
    const lt = tutorA.lessonTypes[0].id;
    const id = assertBooked(await book(studentC, lt, at(D_REVEAL, '09:00')), 'pending');
    assert.deepEqual((await contact()).data, []);
    assert.ifError((await setStatus(tutorA, id, 'confirmed')).error);
    assert.deepEqual((await contact()).data, [PRIVATE]);
    const other = await studentB.client.from('tutor_private').select('*').eq('tutor_id', tutorA.id);
    assert.deepEqual(other.data, [], 'a student without a confirmed booking sees nothing');
    assert.ifError((await setStatus(tutorA, id, 'cancelled')).error);
    assert.deepEqual((await contact()).data, []);
    const declined = assertBooked(await book(studentC, lt, at(D_REVEAL, '15:00')), 'pending');
    assert.ifError((await setStatus(tutorA, declined, 'declined')).error);
    assert.deepEqual((await contact()).data, []);
  });
});

describe('reviews', () => {
  const review = (rating, body = 'מצוין') =>
    studentR.client.from('reviews').insert({ tutor_id: tutorA.id, student_id: studentR.id, rating, body });

  it('4j: insert fails with no booking, a future confirmed booking, a lesson in progress, or a cancelled past booking', async () => {
    assert.equal((await review(5)).error?.code, '42501', 'no booking');
    await fixtureBooking({ tutorId: tutorA.id, studentId: studentR.id, startsAt: at(addDays(today, 9), '09:00'), status: 'confirmed' });
    assert.equal((await review(5)).error?.code, '42501', 'future confirmed booking');
    // Confirmed, started 30 minutes ago, ends in 30 minutes.
    await fixtureBooking({ tutorId: tutorA.id, studentId: studentR.id, startsAt: new Date(Date.now() - HOUR / 2).toISOString(), status: 'confirmed' });
    assert.equal((await review(5)).error?.code, '42501', 'lesson in progress');
    await fixtureBooking({ tutorId: tutorA.id, studentId: studentR.id, startsAt: new Date(Date.now() - 72 * HOUR).toISOString(), status: 'cancelled' });
    assert.equal((await review(5)).error?.code, '42501', 'cancelled past booking');
  });

  it('4j: after a confirmed past lesson: ratings 0 and 6 fail, 5 succeeds, a second review fails', async () => {
    await fixtureBooking({ tutorId: tutorA.id, studentId: studentR.id, startsAt: new Date(Date.now() - 48 * HOUR).toISOString(), status: 'confirmed' });
    assert.equal((await review(0)).error?.code, '23514');
    assert.equal((await review(6)).error?.code, '23514');
    assert.ifError((await review(5)).error);
    assert.equal((await review(4, 'שוב')).error?.code, '23505');
    const mine = await studentR.client.rpc('my_reviewed_tutors');
    assert.deepEqual(mine.data, [tutorA.id]);
  });

  it('4j: a student cannot review on behalf of another student', async () => {
    const { error } = await studentC.client
      .from('reviews')
      .insert({ tutor_id: tutorA.id, student_id: studentR.id, rating: 1, body: '' });
    assert.ok(error);
  });

  it('4j/4b: anon reads reviews of approved tutors without student_id, none of pending tutors', async () => {
    const { data, error } = await anon.from('reviews').select('id, tutor_id, rating, body, created_at').eq('tutor_id', tutorA.id);
    assert.ifError(error);
    assert.equal(data.length, 1);
    assert.equal(data[0].rating, 5);
    const hidden = await anon.from('reviews').select('student_id').eq('tutor_id', tutorA.id);
    assert.equal(hidden.error?.code, '42501');
    const { error: fixtureError } = await admin
      .from('reviews')
      .insert({ tutor_id: tutorP.id, student_id: studentR.id, rating: 3, body: '' });
    assert.ifError(fixtureError);
    assert.deepEqual((await anon.from('reviews').select('id').eq('tutor_id', tutorP.id)).data, []);
  });

  it('4j: reviews cannot be updated or deleted', async () => {
    const upd = await studentR.client.from('reviews').update({ rating: 1 }).eq('tutor_id', tutorA.id);
    assert.equal(upd.error?.code, '42501');
    const del = await studentR.client.from('reviews').delete().eq('tutor_id', tutorA.id);
    assert.equal(del.error?.code, '42501');
  });
});

describe('search', () => {
  const availableOn = async (day) => {
    const { data, error } = await anon.rpc('tutors_available_on', { p_day: day });
    assert.ifError(error);
    return data;
  };

  it('4k: tutors_available_on includes a day with a free slot, not a fully booked day or a day off', async () => {
    assertBooked(await book(studentC, tutorO.lessonTypes[0].id, at(E, '10:00')), 'pending');
    assert.ok(!(await availableOn(E)).includes(tutorO.id), 'fully booked day');
    assert.ok((await availableOn(addDays(E, 1))).includes(tutorO.id), 'free day');
    assert.ok(!(await availableOn(E_DAY_OFF)).includes(tutorO.id), 'day off');
    assert.ok((await availableOn(D)).includes(tutorA.id));
    assert.ok(!(await availableOn(D)).includes(tutorP.id), 'pending tutors never show');
  });
});

describe('parity', () => {
  async function serverSlots(tutor, day, now) {
    const { data, error } = await admin.rpc('free_slots_at', {
      p_tutor: tutor.id,
      p_lesson_type: tutor.lessonTypes[0].id,
      p_day: day,
      p_now: now.toISOString(),
    });
    assert.ifError(error);
    return data.map((s) => new Date(s).toISOString());
  }

  async function clientSlots(tutor, day, now) {
    const [settings, rules, timeOff, busy] = await Promise.all([
      anon.from('tutors').select('buffer_min, horizon_days, min_notice_hours').eq('id', tutor.id).single(),
      anon.from('availability_rules').select('weekday, start_min, end_min').eq('tutor_id', tutor.id),
      anon.from('time_off').select('first_day, last_day').eq('tutor_id', tutor.id),
      anon.rpc('tutor_busy', { p_tutor: tutor.id, p_from: at(day, '00:00'), p_to: at(addDays(day, 1), '00:00') }),
    ]);
    for (const r of [settings, rules, timeOff, busy]) assert.ifError(r.error);
    return computeSlots({
      day,
      now,
      lessonMinutes: tutor.lessonTypes[0].minutes,
      rules: rules.data,
      timeOff: timeOff.data,
      busy: busy.data.map((b) => ({ start: b.busy_from, end: b.busy_to })),
      settings: settings.data,
    }).map((d) => d.toISOString());
  }

  it('4l: free_slots_at matches computeSlots on normal days, a day off and with bookings', async () => {
    const now = new Date();
    for (const [tutor, day] of [[tutorA, D], [tutorA, DAY_OFF], [tutorA, D_REVEAL], [tutorB, D], [tutorO, E], [tutorO, addDays(E, 1)]]) {
      const server = await serverSlots(tutor, day, now);
      assert.deepEqual(await clientSlots(tutor, day, now), server, `${day}`);
    }
    assert.ok((await serverSlots(tutorA, D, now)).length > 0);
  });

  it('4l: parity on the 2027 DST change days with a fixed now', async () => {
    for (const [day, now] of [
      ['2027-03-26', '2027-03-24T00:00:00Z'],
      ['2027-10-31', '2027-10-29T00:00:00Z'],
    ]) {
      const server = await serverSlots(tutorDST, day, new Date(now));
      assert.deepEqual(await clientSlots(tutorDST, day, new Date(now)), server, day);
      assert.equal(server.length, 34, day); // 60-minute lessons: 08:00-11:00 (13) + 14:00-19:00 (21)
    }
    const march = await serverSlots(tutorDST, '2027-03-26', new Date('2027-03-24T00:00:00Z'));
    assert.equal(march[0], '2027-03-26T05:00:00.000Z'); // 08:00 IDT
    const march25 = await serverSlots(tutorDST, '2027-03-25', new Date('2027-03-24T00:00:00Z'));
    assert.equal(march25[0], '2027-03-25T06:00:00.000Z'); // 08:00 IST
  });
});

describe('admin', () => {
  it('7m: admin cannot approve a tutor without a payment link', async () => {
    const { error } = await adm.client.rpc('admin_set_tutor_status', { p_tutor_id: tutor2.id, p_status: 'approved' });
    assert.equal(error?.code, '23514');
    const { data } = await admin.from('tutors').select('status').eq('id', tutor2.id).single();
    assert.equal(data.status, 'pending');
  });

  it('7j: payment_url must be https', async () => {
    const { error } = await tutor2.client
      .from('tutor_private')
      .insert({ tutor_id: tutor2.id, ...PRIVATE, payment_url: 'http://payboxapp.com/x' });
    assert.equal(error?.code, '23514');
    const ok = await tutor2.client.from('tutor_private').insert({ tutor_id: tutor2.id, ...PRIVATE });
    assert.ifError(ok.error);
  });

  it('7l: admin approves a pending tutor via RPC and sees all bookings', async () => {
    const { error } = await adm.client.rpc('admin_set_tutor_status', { p_tutor_id: tutor2.id, p_status: 'approved' });
    assert.ifError(error);
    const { data } = await anon.from('tutors').select('id').eq('id', tutor2.id);
    assert.equal(data.length, 1);
    const { count: adminCount } = await adm.client.from('bookings').select('id', { count: 'exact', head: true });
    const { count: totalCount } = await admin.from('bookings').select('id', { count: 'exact', head: true });
    assert.equal(adminCount, totalCount);
    assert.ok(totalCount > 0);
  });

  it('7l: admin can change a role via RPC', async () => {
    const { error } = await adm.client.rpc('admin_set_role', { p_user_id: studentB.id, p_role: 'tutor' });
    assert.ifError(error);
    const { data } = await admin.from('profiles').select('role').eq('id', studentB.id).single();
    assert.equal(data.role, 'tutor');
  });
});

describe('public contact and photo', () => {
  const CONTACT = { phone: '+972501234567', email: 'tutor@example.com', whatsapp: '+972521234567' };
  const photoUrl = (id, v = 'abc123') => `${SUPABASE_URL}/storage/v1/object/public/avatars/${id}/avatar.jpg?v=${v}`;
  const contactOf = async (id) => {
    const { data, error } = await admin.from('tutors').select('phone, email, whatsapp, photo_url').eq('id', id).single();
    assert.ifError(error);
    return data;
  };

  it('the owner sets its contact and photo; anon reads them on an approved profile only', async () => {
    const own = await tutor1.client
      .from('tutors')
      .update({ ...CONTACT, photo_url: photoUrl(tutor1.id) })
      .eq('id', tutor1.id)
      .select('id');
    assert.equal(own.data?.length, 1, own.error?.message);
    const { data, error } = await anon.from('tutors').select('phone, email, whatsapp, photo_url').eq('id', tutor1.id);
    assert.ifError(error);
    assert.deepEqual(data, [{ ...CONTACT, photo_url: photoUrl(tutor1.id) }]);

    const pending = await tutor4.client.from('tutors').update(CONTACT).eq('id', tutor4.id).select('id');
    assert.equal(pending.data?.length, 1, pending.error?.message);
    assert.deepEqual((await anon.from('tutors').select('phone').eq('id', tutor4.id)).data, []);
    assert.deepEqual((await studentA.client.from('tutors').select('phone').eq('id', tutor4.id)).data, []);
  });

  it('another user or a demoted tutor cannot change a contact or photo', async () => {
    const before1 = await contactOf(tutor1.id);
    for (const user of [tutor3, studentA]) {
      const upd = await user.client.from('tutors').update({ phone: '+972509999999' }).eq('id', tutor1.id).select('id');
      assert.deepEqual(upd.data ?? [], []);
    }
    assert.deepEqual(await contactOf(tutor1.id), before1);

    const beforeS = await contactOf(tutorS.id);
    const demoted = await tutorS.client
      .from('tutors')
      .update({ phone: '+972509999999', photo_url: photoUrl(tutorS.id) })
      .eq('id', tutorS.id)
      .select('id');
    assert.deepEqual(demoted.data ?? [], []);
    assert.deepEqual(await contactOf(tutorS.id), beforeS);
  });

  it('bad phone, email, WhatsApp and photo URLs are rejected with 23514', async () => {
    const bad = [
      { phone: '050-1234567' },
      { phone: '+97231234567' },
      { phone: '+15551234567' },
      { whatsapp: '0521234567' },
      { email: 'not-an-email' },
      { email: 'a b@example.com' },
      { email: `${'a'.repeat(243)}@example.com` },
      { photo_url: photoUrl(tutor1.id) },
      { photo_url: 'https://example.com/avatar.jpg' },
      { photo_url: photoUrl(tutor3.id).replace('/avatar.jpg', '/x.jpg') },
      { photo_url: photoUrl(tutor3.id).split('?')[0] },
    ];
    for (const patch of bad) {
      const { error } = await tutor3.client.from('tutors').update(patch).eq('id', tutor3.id);
      assert.equal(error?.code, '23514', JSON.stringify(patch));
    }
  });

  it('tutor_private holds only the payment link', async () => {
    for (const column of ['phone', 'email']) {
      const { error } = await tutor1.client.from('tutor_private').select(column).eq('tutor_id', tutor1.id);
      assert.ok(error, `tutor_private.${column} should not exist`);
    }
    const { data, error } = await tutor1.client.from('tutor_private').select('*').eq('tutor_id', tutor1.id);
    assert.ifError(error);
    assert.deepEqual(data, [{ tutor_id: tutor1.id, ...PRIVATE }]);
  });
});

describe('subject and level vocabulary', () => {
  const music = { subjects: ['גיטרה', 'יוקולילי'], levels: ['מתחילים', 'ממשיכים'] };

  it('a tutor can insert and update music subjects and levels', async () => {
    const tutor = await makeUser('tutor', music);
    const inserted = await admin.from('tutors').select('subjects, levels').eq('id', tutor.id).single();
    assert.ifError(inserted.error);
    assert.deepEqual(inserted.data, music);
    const updated = await tutor.client
      .from('tutors')
      .update({ subjects: ['פסנתר', 'תאוריה מוזיקלית', 'מתמטיקה'], levels: ['מתקדמים', 'בגרויות'] })
      .eq('id', tutor.id)
      .select('subjects, levels');
    assert.ifError(updated.error);
    assert.deepEqual(updated.data, [
      { subjects: ['פסנתר', 'תאוריה מוזיקלית', 'מתמטיקה'], levels: ['מתקדמים', 'בגרויות'] },
    ]);
  });

  it('an unknown subject or level, or music mixed with garbage, is rejected with 23514', async () => {
    const tutor = await makeUser('tutor', music);
    const bad = [
      { subjects: ['מנדולינה'] },
      { levels: ['על-מתקדמים'] },
      { subjects: ['גיטרה', 'אשפה'] },
      { levels: ['מתחילים', 'אשפה'] },
    ];
    for (const patch of bad) {
      const { error } = await tutor.client.from('tutors').update(patch).eq('id', tutor.id);
      assert.equal(error?.code, '23514', JSON.stringify(patch));
    }
    const { data, error } = await admin.from('tutors').select('subjects, levels').eq('id', tutor.id).single();
    assert.ifError(error);
    assert.deepEqual(data, music);
  });

  it('anon overlap on music subjects returns the music demos and not the academic ones', async () => {
    const { data: demos, error } = await anon
      .from('tutors')
      .select('id, subjects')
      .eq('is_demo', true)
      .eq('status', 'approved');
    assert.ifError(error);
    const musicOnly = demos.filter((d) => d.subjects.every((s) => MUSIC_SUBJECTS.includes(s)));
    const academicOnly = demos.filter((d) => d.subjects.every((s) => SUBJECTS.includes(s)));
    assert.equal(musicOnly.length, 4);
    assert.equal(academicOnly.length, 9);
    const { data: filtered, error: filterError } = await anon
      .from('tutors')
      .select('id')
      .eq('status', 'approved')
      .filter('subjects', 'ov', pgArrayLiteral(MUSIC_SUBJECTS));
    assert.ifError(filterError);
    const ids = new Set(filtered.map((row) => row.id));
    for (const row of musicOnly) assert.ok(ids.has(row.id), row.id);
    for (const row of academicOnly) assert.ok(!ids.has(row.id), row.id);
  });

  it('a pending music tutor stays invisible to anon', async () => {
    const tutor = await makeUser('tutor', { subjects: ['שירה'], levels: ['מתחילים'] });
    assert.deepEqual((await anon.from('tutors').select('id').eq('id', tutor.id)).data, []);
    const filtered = await anon
      .from('tutors')
      .select('id')
      .eq('id', tutor.id)
      .filter('subjects', 'ov', pgArrayLiteral(['שירה']));
    assert.deepEqual(filtered.data, []);
  });

  it('another user cannot change a tutor subjects', async () => {
    const tutor = await makeUser('tutor', music);
    for (const user of [studentA, tutor1]) {
      const upd = await user.client.from('tutors').update({ subjects: ['פסנתר'] }).eq('id', tutor.id).select('id');
      assert.deepEqual(upd.data ?? [], []);
    }
    const { data, error } = await admin.from('tutors').select('subjects').eq('id', tutor.id).single();
    assert.ifError(error);
    assert.deepEqual(data.subjects, music.subjects);
  });
});

describe('avatars storage', () => {
  const JPEG = readFileSync(new URL('../../scripts/assets/demo-avatar-1.jpg', import.meta.url));
  const bucket = (user) => user.client.storage.from('avatars');
  const upload = (user, path, body = JPEG, contentType = 'image/jpeg') =>
    bucket(user).upload(path, body, { contentType, upsert: true, cacheControl: '3600' });
  const exists = async (path) => {
    const [folder, name] = path.split('/');
    const { data, error } = await admin.storage.from('avatars').list(folder, { search: name });
    assert.ifError(error);
    return data.some((o) => o.name === name);
  };
  const own = (user) => `${user.id}/avatar.jpg`;

  it('the owner uploads and replaces its avatar; the public URL serves it as image/jpeg', async () => {
    assert.ifError((await upload(tutor1, own(tutor1))).error);
    assert.ifError((await upload(tutor1, own(tutor1))).error, 'upsert replaces');
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/public/avatars/${own(tutor1)}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/jpeg');
    assert.equal(Buffer.from(await res.arrayBuffer()).length, JPEG.length);
  });

  it('the owner cannot upload under another id or another name', async () => {
    assert.ok((await upload(tutor1, own(tutor3))).error, 'other id');
    assert.ok((await upload(tutor1, `${tutor1.id}/x.jpg`)).error, 'other name');
    assert.equal(await exists(own(tutor3)), false);
    assert.equal(await exists(`${tutor1.id}/x.jpg`), false);
  });

  it('anon, students and demoted tutors cannot upload, replace or delete', async () => {
    assert.ok((await anon.storage.from('avatars').upload(own(tutor1), JPEG, { contentType: 'image/jpeg', upsert: true })).error, 'anon');
    assert.ok((await upload(studentA, own(studentA))).error, 'student, own id');
    assert.ok((await upload(studentA, own(tutor1))).error, 'student, tutor id');
    assert.ok((await upload(tutorS, own(tutorS))).error, 'demoted tutor');
    await anon.storage.from('avatars').remove([own(tutor1)]);
    await bucket(studentA).remove([own(tutor1)]);
    await bucket(tutor3).remove([own(tutor1)]);
    assert.equal(await exists(own(tutor1)), true, 'still there');
  });

  it('files over 300 KB and GIFs are rejected', async () => {
    assert.ok((await upload(tutor3, own(tutor3), Buffer.alloc(301 * 1024, 1))).error, 'too large');
    assert.ok((await upload(tutor3, own(tutor3), JPEG, 'image/gif')).error, 'gif');
    assert.equal(await exists(own(tutor3)), false);
  });

  it('the owner and an admin can delete', async () => {
    assert.ifError((await upload(tutor3, own(tutor3))).error);
    assert.ifError((await bucket(tutor3).remove([own(tutor3)])).error);
    assert.equal(await exists(own(tutor3)), false, 'owner delete');
    const { data, error } = await bucket(adm).remove([own(tutor1)]);
    assert.ifError(error);
    assert.equal(data.length, 1);
    assert.equal(await exists(own(tutor1)), false, 'admin delete');
  });
});
