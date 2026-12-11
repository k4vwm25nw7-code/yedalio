import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';

// Static export renders screens in Node, where there is no window/localStorage.
const isBrowser = typeof window !== 'undefined';

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  client ??= createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      // PKCE binds the magic-link callback to the browser that requested it:
      // the code can only be exchanged with the verifier stored there.
      flowType: 'pkce',
      persistSession: isBrowser,
      autoRefreshToken: isBrowser,
      detectSessionInUrl: isBrowser,
    },
  });
  return client;
}

// Create the client at load time in the browser so it reads the magic-link
// code from the URL before the router can rewrite the URL.
if (isBrowser) getSupabase();
