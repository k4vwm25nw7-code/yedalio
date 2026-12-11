// Usage: node scripts/make-admin.mjs <email>
// Creates the user if missing (confirmed, no email sent) and sets role admin.
import { adminClient, ensureUser } from './lib/supabase-admin.mjs';

const email = process.argv[2];
if (!email || !email.includes('@')) {
  console.error('Usage: node scripts/make-admin.mjs <email>');
  process.exit(1);
}

const admin = adminClient();
const user = await ensureUser(admin, email);
const { error } = await admin.from('profiles').update({ role: 'admin' }).eq('id', user.id);
if (error) throw error;
console.log(`${email} is now an admin.`);
