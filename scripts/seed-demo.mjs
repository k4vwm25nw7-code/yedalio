// Seeds 9 approved DEMO tutors (is_demo=true, name ends with " (דמו)").
// Idempotent: re-running updates the same users and rows. Sends no email.
import { adminClient, ensureUser } from './lib/supabase-admin.mjs';

const DEMO = [
  { name: 'נועה כהן', subjects: ['מתמטיקה', 'פיזיקה'], levels: ['בגרויות'], regions: ['צפון'], online: false, in_person: true, price: 140 },
  { name: 'יואב לוי', subjects: ['אנגלית'], levels: ['יסודי', 'חטיבת ביניים'], regions: ['חיפה'], online: true, in_person: true, price: 110 },
  { name: 'מאיה אברהם', subjects: ['לשון', 'ספרות'], levels: ['חטיבת ביניים', 'בגרויות'], regions: ['מרכז'], online: false, in_person: true, price: 120 },
  { name: 'איתי מזרחי', subjects: ['מדעי המחשב', 'מתמטיקה'], levels: ['בגרויות'], regions: ['תל אביב'], online: true, in_person: true, price: 180 },
  { name: 'שירה פרץ', subjects: ['היסטוריה', 'אזרחות', 'תנ"ך'], levels: ['בגרויות'], regions: ['ירושלים'], online: false, in_person: true, price: 100 },
  { name: 'עומר ביטון', subjects: ['כימיה', 'ביולוגיה'], levels: ['חטיבת ביניים', 'בגרויות'], regions: ['דרום'], online: true, in_person: true, price: 130 },
  { name: 'תמר פרידמן', subjects: ['מתמטיקה'], levels: ['יסודי'], regions: ['יהודה ושומרון'], online: false, in_person: true, price: 90 },
  { name: 'דניאל שפירא', subjects: ['פסיכומטרי כמותי', 'פסיכומטרי מילולי', 'פסיכומטרי אנגלית'], levels: ['פסיכומטרי'], regions: ['אונליין'], online: true, in_person: false, price: 200 },
  { name: 'רוני חדד', subjects: ['ערבית', 'אנגלית'], levels: ['יסודי', 'חטיבת ביניים', 'בגרויות'], regions: ['אונליין', 'מרכז'], online: true, in_person: true, price: 115 },
];

const admin = adminClient();

for (const [i, t] of DEMO.entries()) {
  const n = i + 1;
  const user = await ensureUser(admin, `demo-tutor-${n}@example.com`);
  const tutor = {
    id: user.id,
    display_name: `${t.name} (דמו)`,
    photo_url: null,
    bio: `פרופיל הדגמה. ${t.name} מלמד/ת ${t.subjects.join(', ')} בסבלנות ובגישה אישית.`,
    subjects: t.subjects,
    levels: t.levels,
    regions: t.regions,
    online: t.online,
    in_person: t.in_person,
    price_ils: t.price,
    status: 'approved',
    is_demo: true,
  };
  const { error: tutorError } = await admin.from('tutors').upsert(tutor, { onConflict: 'id' });
  if (tutorError) throw tutorError;
  const { error: privError } = await admin.from('tutor_private').upsert(
    {
      tutor_id: user.id,
      payment_url: `https://payboxapp.com/demo-${n}`,
      phone: `050-000000${n}`,
      email: `demo-tutor-${n}@example.com`,
    },
    { onConflict: 'tutor_id' },
  );
  if (privError) throw privError;
}

const { count, error } = await admin
  .from('tutors')
  .select('id', { count: 'exact', head: true })
  .eq('is_demo', true)
  .eq('status', 'approved');
if (error) throw error;
console.log(`Demo tutors (approved, is_demo): ${count}`);
