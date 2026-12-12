// Seeds 13 approved DEMO tutors (is_demo=true, name ends with " (דמו)") with
// realistic calendars: Sun-Thu afternoon/evening hours with a break, Friday
// mornings for some, and 2-3 lesson types (45/60/90 minutes). Nine teach
// academic subjects; four teach instruments. Idempotent:
// re-running updates the same users, updates demo lesson types in place (one
// per length, so their ids and the bookings that reference them survive) and
// replaces demo weekly hours. Every demo gets a fake phone and email; the
// two shown first in browse also get WhatsApp and an abstract avatar from
// scripts/assets, whose ?v= is a hash of the file so reruns keep the same URL.
// Sends no email.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { adminClient, ensureUser } from './lib/supabase-admin.mjs';

// hours: Sun-Thu ranges as [start, end] in "HH:MM"; friday: optional Friday range.
// lessons: which of the 45/60/90-minute types to offer; price is the 60-minute price.
// avatar: optional n of scripts/assets/demo-avatar-n.jpg (also turns on WhatsApp).
const DEMO = [
  { name: 'נועה כהן', subjects: ['מתמטיקה', 'פיזיקה'], levels: ['בגרויות'], regions: ['צפון'], online: false, in_person: true, price: 140, calendar: { lessons: [60, 90], hours: [['15:00', '18:00'], ['18:30', '21:00']], friday: ['09:00', '13:00'], buffer: 15 } },
  { name: 'יואב לוי', subjects: ['אנגלית'], levels: ['יסודי', 'חטיבת ביניים'], regions: ['חיפה'], online: true, in_person: true, price: 110, calendar: { lessons: [45, 60], hours: [['14:00', '17:30'], ['18:00', '20:00']], friday: null, buffer: 10 } },
  { name: 'מאיה אברהם', subjects: ['לשון', 'ספרות'], levels: ['חטיבת ביניים', 'בגרויות'], regions: ['מרכז'], online: false, in_person: true, price: 120, calendar: { lessons: [45, 60, 90], hours: [['16:00', '19:00'], ['19:30', '21:30']], friday: ['08:30', '12:30'], buffer: 0 } },
  { name: 'איתי מזרחי', subjects: ['מדעי המחשב', 'מתמטיקה'], levels: ['בגרויות'], regions: ['תל אביב'], online: true, in_person: true, price: 180, calendar: { lessons: [60, 90], hours: [['17:00', '19:00'], ['19:30', '22:30']], friday: null, buffer: 15 } },
  { name: 'שירה פרץ', subjects: ['היסטוריה', 'אזרחות', 'תנ"ך'], levels: ['בגרויות'], regions: ['ירושלים'], online: false, in_person: true, price: 100, calendar: { lessons: [60, 90], hours: [['15:30', '18:30'], ['19:00', '21:00']], friday: ['09:00', '12:00'], buffer: 10 } },
  { name: 'עומר ביטון', subjects: ['כימיה', 'ביולוגיה'], levels: ['חטיבת ביניים', 'בגרויות'], regions: ['דרום'], online: true, in_person: true, price: 130, calendar: { lessons: [45, 60, 90], hours: [['14:30', '17:00'], ['17:30', '20:30']], friday: null, buffer: 0 } },
  { name: 'תמר פרידמן', subjects: ['מתמטיקה'], levels: ['יסודי'], regions: ['יהודה ושומרון'], online: false, in_person: true, price: 90, calendar: { lessons: [45, 60], hours: [['14:00', '16:00'], ['16:30', '19:00']], friday: ['08:00', '11:00'], buffer: 15 } },
  { name: 'דניאל שפירא', avatar: 2, subjects: ['פסיכומטרי כמותי', 'פסיכומטרי מילולי', 'פסיכומטרי אנגלית'], levels: ['פסיכומטרי'], regions: ['אונליין'], online: true, in_person: false, price: 200, calendar: { lessons: [60, 90], hours: [['16:00', '18:30'], ['19:00', '22:00']], friday: ['10:00', '14:00'], buffer: 15 } },
  { name: 'רוני חדד', avatar: 1, subjects: ['ערבית', 'אנגלית'], levels: ['יסודי', 'חטיבת ביניים', 'בגרויות'], regions: ['אונליין', 'מרכז'], online: true, in_person: true, price: 115, calendar: { lessons: [45, 60, 90], hours: [['15:00', '17:00'], ['17:30', '21:00']], friday: null, buffer: 10 } },
  { name: 'גל עדן', subjects: ['גיטרה', 'יוקולילי'], levels: ['מתחילים', 'ממשיכים'], regions: ['תל אביב'], online: false, in_person: true, price: 150, calendar: { lessons: [45, 60], hours: [['15:00', '18:00'], ['18:30', '21:00']], friday: ['09:00', '12:00'], buffer: 10 } },
  { name: 'מיכל ארד', subjects: ['פסנתר', 'תאוריה מוזיקלית'], levels: ['מתקדמים'], regions: ['אונליין'], online: true, in_person: false, price: 180, calendar: { lessons: [60, 90], hours: [['16:00', '19:00'], ['19:30', '22:00']], friday: null, buffer: 15 } },
  { name: 'יובל דהן', avatar: 2, subjects: ['תופים', 'גיטרה בס'], levels: ['מתחילים'], regions: ['מרכז'], online: true, in_person: true, price: 130, calendar: { lessons: [45, 60, 90], hours: [['14:00', '17:00'], ['17:30', '20:30']], friday: ['10:00', '13:00'], buffer: 0 } },
  { name: 'הדר אלון', avatar: 1, subjects: ['שירה', 'כינור'], levels: ['ממשיכים', 'מתקדמים'], regions: ['חיפה'], online: false, in_person: true, price: 140, calendar: { lessons: [45, 60], hours: [['15:30', '18:30'], ['19:00', '21:30']], friday: null, buffer: 10 } },
];

const LESSON_NAMES = { 45: 'שיעור קצר', 60: 'שיעור פרטי', 90: 'שיעור כפול' };
const LESSON_PRICE_FACTOR = { 45: 0.8, 60: 1, 90: 1.4 };

const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

function rulesFor(tutorId, { hours, friday }) {
  const rows = [];
  for (const weekday of [0, 1, 2, 3, 4]) {
    for (const [start, end] of hours) rows.push({ tutor_id: tutorId, weekday, start_min: toMinutes(start), end_min: toMinutes(end) });
  }
  if (friday) rows.push({ tutor_id: tutorId, weekday: 5, start_min: toMinutes(friday[0]), end_min: toMinutes(friday[1]) });
  return rows;
}

function lessonTypesFor(tutorId, price, { lessons }) {
  return lessons.map((minutes) => ({
    tutor_id: tutorId,
    name: LESSON_NAMES[minutes],
    minutes,
    price_ils: Math.round((price * LESSON_PRICE_FACTOR[minutes]) / 5) * 5,
  }));
}

// Matches existing rows by length: updates them, inserts missing lengths and
// deletes lengths no longer offered (refused while an upcoming booking uses one).
async function syncLessonTypes(tutorId, rows) {
  const { data: existing, error } = await admin.from('lesson_types').select('id, minutes').eq('tutor_id', tutorId);
  if (error) throw error;
  const byMinutes = new Map(existing.map((t) => [t.minutes, t.id]));
  for (const row of rows) {
    const id = byMinutes.get(row.minutes);
    const { error: writeError } = id
      ? await admin.from('lesson_types').update({ name: row.name, price_ils: row.price_ils }).eq('id', id)
      : await admin.from('lesson_types').insert(row);
    if (writeError) throw writeError;
    byMinutes.delete(row.minutes);
  }
  for (const id of byMinutes.values()) {
    const { error: deleteError } = await admin.from('lesson_types').delete().eq('id', id);
    if (deleteError) throw deleteError;
  }
}

async function replaceRows(table, tutorId, rows) {
  const { error: deleteError } = await admin.from(table).delete().eq('tutor_id', tutorId);
  if (deleteError) throw deleteError;
  const { error } = await admin.from(table).insert(rows);
  if (error) throw error;
}

const admin = adminClient();

// Uploads the demo avatar to <uid>/avatar.jpg and returns its photo_url.
async function uploadAvatar(tutorId, n) {
  const file = readFileSync(new URL(`./assets/demo-avatar-${n}.jpg`, import.meta.url));
  const path = `${tutorId}/avatar.jpg`;
  const bucket = admin.storage.from('avatars');
  const { error } = await bucket.upload(path, file, { contentType: 'image/jpeg', upsert: true, cacheControl: '3600' });
  if (error) throw error;
  const v = createHash('sha256').update(file).digest('hex').slice(0, 12);
  return `${bucket.getPublicUrl(path).data.publicUrl}?v=${v}`;
}

for (const [i, t] of DEMO.entries()) {
  const n = i + 1;
  const user = await ensureUser(admin, `demo-tutor-${n}@example.com`);
  const { data: existing, error: existingError } = await admin
    .from('tutors')
    .select('is_demo')
    .eq('id', user.id)
    .maybeSingle();
  if (existingError) throw existingError;
  if (existing && !existing.is_demo) throw new Error(`demo-tutor-${n} has a non-demo tutor profile; refusing to touch it`);
  // +9725 plus 8 digits. Tutor 10 is +972500000010; concatenating the index breaks there.
  const phone = `+9725${String(n).padStart(8, '0')}`;
  const tutor = {
    id: user.id,
    display_name: `${t.name} (דמו)`,
    photo_url: t.avatar ? await uploadAvatar(user.id, t.avatar) : null,
    phone,
    email: `demo-tutor-${n}@example.com`,
    whatsapp: t.avatar ? phone : null,
    bio: `פרופיל הדגמה. ${t.name} מלמד/ת ${t.subjects.join(', ')} בסבלנות ובגישה אישית.`,
    subjects: t.subjects,
    levels: t.levels,
    regions: t.regions,
    online: t.online,
    in_person: t.in_person,
    status: 'approved',
    is_demo: true,
    buffer_min: t.calendar.buffer,
    horizon_days: 30,
    min_notice_hours: 12,
    cancel_window_hours: 24,
    auto_confirm: false,
  };
  const { error: tutorError } = await admin.from('tutors').upsert(tutor, { onConflict: 'id' });
  if (tutorError) throw tutorError;
  const { error: privError } = await admin
    .from('tutor_private')
    .upsert({ tutor_id: user.id, payment_url: `https://payboxapp.com/demo-${n}` }, { onConflict: 'tutor_id' });
  if (privError) throw privError;
  // Lesson types first: their trigger sets tutors.price_ils to the cheapest one.
  await syncLessonTypes(user.id, lessonTypesFor(user.id, t.price, t.calendar));
  await replaceRows('availability_rules', user.id, rulesFor(user.id, t.calendar));
}

const { data: demos, error } = await admin
  .from('tutors')
  .select('id, lesson_types(count), availability_rules(count)')
  .eq('is_demo', true)
  .eq('status', 'approved');
if (error) throw error;
const total = (key) => demos.reduce((sum, d) => sum + d[key][0].count, 0);
console.log(
  `Demo tutors (approved, is_demo): ${demos.length}; lesson types: ${total('lesson_types')}; weekly ranges: ${total('availability_rules')}`,
);
