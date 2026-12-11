// RLS tests against the LIVE Supabase project. Requires the service role key
// file and SUPABASE_ACCESS_TOKEN (for the pg_tables check). All throwaway users
// are deleted in after(), even when a test fails.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { adminClient, anonClient, cleanup, createdUserIds, makeUsers } from '../helpers.mjs';

const REF = process.env.SUPABASE_PROJECT_REF ?? 'splafkvueovbfavyllfd';
const admin = adminClient();
const anon = anonClient();
const future = () => new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
const PRIVATE = { payment_url: 'https://payboxapp.com/test', phone: '050-1234567', email: 'tutor@example.com' };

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

async function bookingStatus(id) {
  const { data, error } = await admin.from('bookings').select('status').eq('id', id).single();
  assert.ifError(error);
  return data.status;
}

// tutor4 stays pending but has valid private data, so only the admin check
// can stop its approval.
let adm, studentA, studentB, tutor1, tutor2, tutor3, tutor4, bookingId;

before(async () => {
  [adm, studentA, studentB, tutor1, tutor2, tutor3, tutor4] = await makeUsers([
    ['admin'],
    ['student'],
    ['student'],
    ['tutor'],
    ['tutor'],
    ['tutor'],
    ['tutor'],
  ]);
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
});

describe('schema', () => {
  it('7a: RLS is enabled on every public table', async () => {
    const rows = await managementQuery(
      "select tablename, rowsecurity from pg_tables where schemaname = 'public'",
    );
    assert.ok(rows.length >= 4);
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
  it('7d: a tutor cannot set its own status or is_demo', async () => {
    for (const patch of [{ status: 'approved' }, { is_demo: true }]) {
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
      price_ils: 100,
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
});

describe('bookings', () => {
  it('7g: a student cannot book for someone else, a pending tutor, or the past', async () => {
    const base = { student_id: studentA.id, tutor_id: tutor1.id, starts_at: future(), note: 'שלום' };
    const cases = [
      { ...base, student_id: studentB.id },
      { ...base, tutor_id: tutor2.id },
      { ...base, starts_at: new Date(Date.now() - 3600 * 1000).toISOString() },
    ];
    for (const row of cases) {
      const { error } = await studentA.client.from('bookings').insert(row);
      assert.ok(error, `insert should fail: ${JSON.stringify(row)}`);
    }
    const { data, error } = await studentA.client.from('bookings').insert(base).select('id').single();
    assert.ifError(error);
    bookingId = data.id;
  });

  it('7g: a tutor cannot book its own profile or any other tutor', async () => {
    const row = (user, tutorId) => ({ student_id: user.id, tutor_id: tutorId, starts_at: future(), note: 'שלום' });
    const self = await tutor1.client.from('bookings').insert(row(tutor1, tutor1.id));
    assert.equal(self.error?.code, '42501', 'self-booking should be denied');
    const other = await tutor3.client.from('bookings').insert(row(tutor3, tutor1.id));
    assert.equal(other.error?.code, '42501', 'tutor booking another tutor should be denied');
    const { count } = await admin
      .from('bookings')
      .select('id', { count: 'exact', head: true })
      .in('student_id', [tutor1.id, tutor3.id]);
    assert.equal(count, 0);
  });

  it('7f: the booking is invisible to a second student and a second tutor', async () => {
    for (const user of [studentB, tutor3]) {
      const { data, error } = await user.client.from('bookings').select('id').eq('id', bookingId);
      assert.ifError(error);
      assert.deepEqual(data, []);
    }
    const own = await studentA.client.from('bookings').select('id').eq('id', bookingId);
    assert.equal(own.data.length, 1);
    const tutors = await tutor1.client.from('bookings').select('id').eq('id', bookingId);
    assert.equal(tutors.data.length, 1);
  });

  it('7i: before accept the student gets no tutor_private rows', async () => {
    const { data, error } = await studentA.client.from('tutor_private').select('*').eq('tutor_id', tutor1.id);
    assert.ifError(error);
    assert.deepEqual(data, []);
  });

  it('7h: the student and third parties cannot change the booking status', async () => {
    for (const user of [studentA, studentB, tutor3]) {
      await user.client.from('bookings').update({ status: 'accepted' }).eq('id', bookingId);
      assert.equal(await bookingStatus(bookingId), 'requested');
    }
  });

  it('7h: the tutor cannot move requested -> cancelled', async () => {
    const { error } = await tutor1.client.from('bookings').update({ status: 'cancelled' }).eq('id', bookingId);
    assert.ok(error);
    assert.equal(await bookingStatus(bookingId), 'requested');
  });

  it('7h: the tutor accepts, then cannot move accepted -> declined', async () => {
    const accept = await tutor1.client.from('bookings').update({ status: 'accepted' }).eq('id', bookingId);
    assert.ifError(accept.error);
    assert.equal(await bookingStatus(bookingId), 'accepted');
    const decline = await tutor1.client.from('bookings').update({ status: 'declined' }).eq('id', bookingId);
    assert.ok(decline.error);
    assert.equal(await bookingStatus(bookingId), 'accepted');
  });

  it('7i: after accept the student sees the payment link and contact', async () => {
    const { data, error } = await studentA.client
      .from('tutor_private')
      .select('payment_url, phone, email')
      .eq('tutor_id', tutor1.id);
    assert.ifError(error);
    assert.deepEqual(data, [PRIVATE]);
    const other = await studentB.client.from('tutor_private').select('*').eq('tutor_id', tutor1.id);
    assert.deepEqual(other.data, []);
  });
});

describe('payment url and admin', () => {
  it('7m: admin cannot approve a tutor without payment and contact details', async () => {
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
    const all = await adm.client.from('bookings').select('id').eq('id', bookingId);
    assert.ifError(all.error);
    assert.equal(all.data.length, 1);
    const { count: adminCount } = await adm.client.from('bookings').select('id', { count: 'exact', head: true });
    const { count: totalCount } = await admin.from('bookings').select('id', { count: 'exact', head: true });
    assert.equal(adminCount, totalCount);
  });

  it('7l: admin can change a role via RPC', async () => {
    const { error } = await adm.client.rpc('admin_set_role', { p_user_id: studentB.id, p_role: 'tutor' });
    assert.ifError(error);
    const { data } = await admin.from('profiles').select('role').eq('id', studentB.id).single();
    assert.equal(data.role, 'tutor');
  });
});
