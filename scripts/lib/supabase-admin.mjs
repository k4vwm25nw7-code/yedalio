// Service-role helpers for local scripts and tests. The key is read at runtime
// from a file outside the repo and must never be printed or committed.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { createClient } from '@supabase/supabase-js';

import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../../src/lib/config.ts';

export { SUPABASE_ANON_KEY, SUPABASE_URL };

const KEY_FILE =
  process.env.SUPABASE_SERVICE_ROLE_KEY_FILE ??
  join(homedir(), '.config', 'supabase-yedalio', 'service-role-key');

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };

export function adminClient() {
  let key;
  try {
    key = readFileSync(KEY_FILE, 'utf8').trim();
  } catch {
    throw new Error(`Cannot read the service role key file (set SUPABASE_SERVICE_ROLE_KEY_FILE)`);
  }
  return createClient(SUPABASE_URL, key, noSession);
}

export function anonClient() {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, noSession);
}

export async function findUserByEmail(admin, email) {
  const wanted = email.toLowerCase();
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const user = data.users.find((u) => u.email?.toLowerCase() === wanted);
    if (user) return user;
    if (data.users.length < 1000) return null;
  }
}

// Creates a confirmed user without sending any email.
export async function ensureUser(admin, email) {
  const existing = await findUserByEmail(admin, email);
  if (existing) return existing;
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (error) throw error;
  return data.user;
}

// Returns a signed-in anon client for the user, without sending any email:
// generateLink only returns the token, verifyOtp exchanges it for a session.
export async function signInAs(admin, email) {
  const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  if (error) throw error;
  const client = anonClient();
  const { data: auth, error: otpError } = await client.auth.verifyOtp({
    type: 'magiclink',
    token_hash: data.properties.hashed_token,
  });
  if (otpError) throw otpError;
  return { client, session: auth.session };
}
