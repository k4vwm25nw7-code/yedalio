// Captures 390x844 @2x screenshots of the main screens (plus my-bookings with
// lessons, empty and loading) with headless Chrome over raw CDP (Node's
// built-in WebSocket). Signed-in screens use fixture
// users: unsigned local sessions, injected only into trusted origins, that the
// live API would reject. Browser REST and RPC calls (role lookups included) are
// answered locally: real demo tutors with their real lesson types and hours,
// plus fixtures (users, the screenshot tutor and its calendar, bookings, busy
// ranges, reviews) generated relative to now. Avatar images are served from
// scripts/assets, matched by their ?v= file hash. Browser auth calls are blocked.
// The script only reads demo tutors with the anon key; nothing is written to
// the live database. Chrome is cleaned up on completion or interruption.
//
// Usage: node scripts/screenshots.mjs [--url http://localhost:3000/mifgash/] [--out DIR]
import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';

import { addDays, computeSlots, jerusalemDay, MUSIC_SUBJECTS, weekdayOf, zonedToUtc } from '../src/lib/domain.ts';

import { anonClient, SUPABASE_URL } from './lib/supabase-admin.mjs';

const { values: args } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:3000/mifgash/' },
    out: { type: 'string', default: '/workspace/apps/mifgash-screens' },
    chrome: { type: 'string', default: '/usr/bin/google-chrome' },
  },
});
const BASE = args.url.endsWith('/') ? args.url : `${args.url}/`;
// Local dev/preview servers and the GitHub Pages site (the auth redirect allow-list).
const TRUSTED_ORIGINS = [
  'http://localhost:3000',
  'http://localhost:8081',
  'https://k4vwm25nw7-code.github.io',
];
const ORIGIN = new URL(BASE).origin;
if (!TRUSTED_ORIGINS.includes(ORIGIN)) {
  console.error(`Refusing to inject sessions into untrusted origin ${ORIGIN}`);
  process.exit(1);
}
// Demo avatars by the ?v= hash the seed puts in their photo_url.
const AVATAR_FILES = new Map(
  [1, 2].map((n) => {
    const file = readFileSync(new URL(`./assets/demo-avatar-${n}.jpg`, import.meta.url));
    return [createHash('sha256').update(file).digest('hex').slice(0, 12), file];
  }),
);
const AVATAR_PREFIX = '/storage/v1/object/public/avatars/';
const avatarUrl = (id) => `${SUPABASE_URL}${AVATAR_PREFIX}${id}/avatar.jpg?v=${[...AVATAR_FILES.keys()][0]}`;
const STORAGE_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;
const CDP_TIMEOUT = 5000;
const stop = new AbortController();
const { signal } = stop;

class Cdp {
  #id = 0;
  #pending = new Map();
  #handlers = new Map();
  constructor(ws) {
    this.ws = ws;
    ws.addEventListener('error', () => stop.abort(new Error('Chrome CDP socket failed')));
    ws.addEventListener('close', () => stop.abort(new Error('Chrome CDP socket closed')));
    ws.addEventListener('message', async (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.method) await this.#handlers.get(msg.method)?.(msg.params);
        else this.#pending.get(msg.id)?.(msg);
      } catch {
        stop.abort(new Error('Could not handle a Chrome CDP message'));
      }
    });
  }
  static async connect(url) {
    const connecting = AbortSignal.any([signal, AbortSignal.timeout(CDP_TIMEOUT)]);
    connecting.throwIfAborted();
    const ws = new WebSocket(url);
    // Install the socket handlers before waiting for it to open.
    const cdp = new Cdp(ws);
    try {
      await new Promise((resolve, reject) => {
        ws.addEventListener('open', resolve, { once: true, signal: connecting });
        connecting.addEventListener('abort', () => reject(connecting.reason), { once: true });
      });
      return cdp;
    } catch (error) {
      ws.close();
      throw error;
    }
  }
  on(method, handler) {
    this.#handlers.set(method, handler);
  }
  async send(method, params = {}) {
    signal.throwIfAborted();
    if (this.ws.readyState !== WebSocket.OPEN) throw new Error('Chrome CDP socket is not open');
    const id = ++this.#id;
    return new Promise((resolve, reject) => {
      const finish = (error, value) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        this.#pending.delete(id);
        if (error) reject(error);
        else resolve(value);
      };
      const abort = () => finish(signal.reason);
      const timer = setTimeout(() => finish(new Error(`${method} timed out`)), CDP_TIMEOUT);
      signal.addEventListener('abort', abort, { once: true });
      this.#pending.set(id, (msg) =>
        finish(msg.error && new Error(`${method} failed (CDP ${msg.error.code})`), msg.result),
      );
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch {
        finish(new Error(`Could not send ${method} to Chrome`));
      }
    });
  }
  async eval(expression) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error('Chrome page evaluation failed');
    return result.value;
  }
}

function launchChrome() {
  const profile = mkdtempSync(join(tmpdir(), 'mifgash-chrome-'));
  const proc = spawn(
    args.chrome,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--hide-scrollbars',
      '--lang=he-IL',
      ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  let cdp;
  let closed = false;
  proc.on('error', () => stop.abort(new Error('Could not launch or signal Chrome')));
  const exited = new Promise((resolve) =>
    proc.once('close', () => {
      closed = true;
      stop.abort(new Error('Chrome exited'));
      resolve();
    }),
  );
  const kill = (sig) => {
    if (proc.pid && proc.exitCode === null && proc.signalCode === null && !closed) proc.kill(sig);
  };
  const connect = async () => {
    const portFile = join(profile, 'DevToolsActivePort');
    let port;
    for (let i = 0; i < 100; i++) {
      signal.throwIfAborted();
      if (existsSync(portFile)) port = readFileSync(portFile, 'utf8').split('\n')[0];
      if (port) break;
      await sleep(100, undefined, { signal });
    }
    if (!/^\d+$/.test(port ?? '')) throw new Error('Chrome debugger did not start');
    const res = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, {
      method: 'PUT',
      signal: AbortSignal.any([signal, AbortSignal.timeout(CDP_TIMEOUT)]),
    });
    if (!res.ok) throw new Error(`Chrome debugger returned HTTP ${res.status}`);
    const target = await res.json();
    cdp = await Cdp.connect(target.webSocketDebuggerUrl);
    return cdp;
  };
  const close = async () => {
    cdp?.ws.close();
    kill('SIGTERM');
    await Promise.race([exited, sleep(2000, undefined, { ref: false })]);
    if (!closed) {
      kill('SIGKILL');
      await Promise.race([exited, sleep(2000, undefined, { ref: false })]);
    }
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    if (!closed) throw new Error('Chrome shutdown timed out');
  };
  return { connect, close, kill };
}

async function waitForText(cdp, texts, timeoutMs = 20000) {
  const check = `(${JSON.stringify(texts)}).every((t) => document.body.innerText.includes(t))`;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await cdp.eval(check)) return;
    await sleep(250, undefined, { signal });
  }
  // Report only the route and missing markers: page text can hold private data.
  const missing = await cdp.eval(`(${JSON.stringify(texts)}).filter((t) => !document.body.innerText.includes(t))`);
  const route = await cdp.eval('location.pathname');
  throw new Error(`Timed out on ${route} waiting for: ${missing.join(', ')}`);
}

// Visible photos must have loaded before a capture (the browser serves them
// from the fixture handler, so this is quick).
async function waitForImages(cdp, timeoutMs = 20000) {
  const check = `[...document.images]
    .filter((img) => img.getBoundingClientRect().top < innerHeight)
    .every((img) => img.complete && img.naturalWidth > 0)`;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await cdp.eval(check)) return;
    await sleep(250, undefined, { signal });
  }
  throw new Error('Timed out waiting for images');
}

// Heebo swaps in after first paint and reflows the text, so wait for every
// weight before tapping (a tap point measured earlier can miss) or capturing.
// Short synchronous polls, like waitForText, so no evaluation spans a reload.
// Each poll requests every weight (a face no text uses yet, like 400 on the
// loading screen, would otherwise never load) without awaiting the promise.
async function waitForFonts(cdp, timeoutMs = 20000) {
  const check = `['400', '500', '700'].every((w) => {
    void document.fonts.load(w + ' 16px Heebo').catch(() => {});
    return [...document.fonts].some((f) =>
      f.family.replace(/"/g, '') === 'Heebo' && String(f.weight) === w && f.status === 'loaded');
  })`;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await cdp.eval(check)) return;
    await sleep(250, undefined, { signal });
  }
  throw new Error('Timed out waiting for the Heebo font');
}

async function navigate(cdp, path) {
  const { errorText } = await cdp.send('Page.navigate', { url: new URL(path, BASE).href });
  if (errorText) throw new Error('Chrome could not navigate to the screenshot page');
}

// Taps the center of the innermost element whose text starts with `text`
// (a real pointer event, like a finger), scrolled into view first.
async function tap(cdp, text) {
  const point = await cdp.eval(`(() => {
    const all = [...document.querySelectorAll('body *')].filter((el) => el.textContent.trim().startsWith(${JSON.stringify(text)}));
    const el = all.find((e) => ![...e.children].some((c) => all.includes(c)));
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if (!point) throw new Error(`Nothing to tap: ${text}`);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
  }
}

const VIEWPORT = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };

// Grows the viewport to the page's full height (header plus the whole
// scrolled content), so one shot can show more than a phone screen.
async function growToContent(cdp) {
  const height = await cdp.eval(`(() => {
    const scroller = [...document.querySelectorAll('body *')]
      .filter((e) => e.scrollHeight > e.clientHeight && getComputedStyle(e).overflowY !== 'visible')
      .sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
    if (!scroller) return document.documentElement.scrollHeight;
    return Math.ceil(scroller.getBoundingClientRect().top + scroller.scrollHeight);
  })()`);
  await cdp.send('Emulation.setDeviceMetricsOverride', { ...VIEWPORT, height: Math.max(VIEWPORT.height, height) });
}

// before: optional async step after waitFor (tap, scroll), then waitAfter.
// fullHeight: capture the whole page instead of one phone screen.
async function shoot(cdp, name, { path, session, waitFor, before, waitAfter = [], fullHeight = false }) {
  await navigate(cdp, '');
  await waitForText(cdp, ['מפגש']);
  // The origin check runs in the same evaluation as the write, so a redirect
  // after load cannot receive the session.
  const injected = await cdp.eval(`(() => {
    if (location.origin !== ${JSON.stringify(ORIGIN)}) return false;
    localStorage.clear();
    ${session ? `localStorage.setItem(${JSON.stringify(STORAGE_KEY)}, ${JSON.stringify(JSON.stringify(session))});` : ''}
    return true;
  })()`);
  if (!injected) throw new Error('Page left the trusted origin; session not injected');
  await navigate(cdp, path);
  await waitForText(cdp, waitFor);
  await waitForFonts(cdp);
  if (before) {
    await before();
    await waitForText(cdp, waitAfter);
  }
  if (fullHeight) await growToContent(cdp);
  await waitForImages(cdp);
  await sleep(500, undefined, { signal });
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  if (fullHeight) await cdp.send('Emulation.setDeviceMetricsOverride', VIEWPORT);
  const file = join(args.out, `${name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  console.log(`wrote ${file}`);
}

// The dashboard and admin show examples, never real booking notes.
const PENDING_NAME = 'אורי גולן';
const FIXTURE_TUTOR_NAME = 'מורה לצילום מסך';
const FIXTURE_NOTE = 'היי, אשמח לשיעור הכנה לבגרות 5 יחידות במתמטיקה.';
const FIXTURE_CONTACT = { phone: '+972500000000', email: 'screenshot-tutor@example.com', whatsapp: '+972500000000' };
const TUTOR_FIELDS = {
  display_name: FIXTURE_TUTOR_NAME,
  bio: 'מורה למתמטיקה ולפיזיקה, 6 שנות ניסיון.',
  subjects: ['מתמטיקה', 'פיזיקה'],
  levels: ['חטיבת ביניים', 'בגרויות'],
  regions: ['תל אביב', 'אונליין'],
  online: true,
  in_person: true,
};
const SETTINGS = { buffer_min: 15, horizon_days: 30, min_notice_hours: 12, cancel_window_hours: 24, auto_confirm: false };
const fixtureTutor = (id, name, status) => ({
  ...TUTOR_FIELDS, ...FIXTURE_CONTACT, ...SETTINGS, id, display_name: name, photo_url: avatarUrl(id), price_ils: 120, status, is_demo: false,
});
const fixtureId = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const base64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
// A signed-in session for a fixture user. The token is unsigned, so it is
// useless against the live API; every request carrying it is answered locally.
function fixtureUser(n, role) {
  const id = fixtureId(n);
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const email = `screenshot-${role}@example.com`;
  const user = {
    id,
    aud: 'authenticated',
    role: 'authenticated',
    email,
    app_metadata: { provider: 'email' },
    user_metadata: {},
    created_at: new Date().toISOString(),
  };
  const accessToken = [
    base64url({ alg: 'none', typ: 'JWT' }),
    base64url({ sub: id, role: 'authenticated', aud: 'authenticated', email, exp }),
    'fixture',
  ].join('.');
  return {
    id,
    role,
    session: {
      access_token: accessToken,
      refresh_token: 'fixture',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: exp,
      user,
    },
  };
}
const hm = (hhmm) => hhmm.split(':').map(Number).reduce((h, m) => h * 60 + m);
const REVIEWS = [
  { rating: 5, body: 'הסבירה סבלנית וברורה, הבת שלי עלתה ב-20 נקודות במבחן.' },
  { rating: 5, body: 'שיעורים מסודרים ותמיד בזמן.' },
  { rating: 4, body: 'עזרה מאוד לקראת הבגרות.' },
];

// Everything the browser may ask for. Times are relative to now, in Israel time.
function buildFixtures(demos, demoCalendar, { tutor, learner }) {
  const now = new Date();
  const today = jerusalemDay(now);
  // On Friday and Saturday the rest of the week is past, so the lessons go in
  // next week and the dashboard shot moves forward one week.
  const nextWeek = weekdayOf(today) >= 5;
  const weekStart = addDays(today, -weekdayOf(today) + (nextWeek ? 7 : 0));
  const lessonTypes = [
    { id: fixtureId(11), tutor_id: tutor.id, name: 'שיעור קצר', minutes: 45, price_ils: 100 },
    { id: fixtureId(12), tutor_id: tutor.id, name: 'שיעור פרטי', minutes: 60, price_ils: 120 },
    { id: fixtureId(13), tutor_id: tutor.id, name: 'שיעור כפול', minutes: 90, price_ils: 170 },
  ];
  const rules = [0, 1, 2, 3, 4]
    .flatMap((weekday) => [[weekday, '16:00', '19:00'], [weekday, '19:30', '21:30']])
    .concat([[5, '09:00', '13:00']])
    .map(([weekday, from, to], i) => ({ id: fixtureId(100 + i), tutor_id: tutor.id, weekday, start_min: hm(from), end_min: hm(to) }));
  const timeOff = [{ id: fixtureId(200), tutor_id: tutor.id, first_day: addDays(today, 21), last_day: addDays(today, 24) }];
  // A week of lessons for the dashboard and admin; only future ones may still be pending.
  const week = [[0, '16:00', 1], [0, '19:30', 2], [1, '17:00', 1], [2, '16:00', 0], [2, '18:00', 1], [3, '19:30', 2], [4, '16:30', 1], [5, '10:00', 1]];
  const bookings = week.map(([offset, time, type], i) => {
    const day = addDays(weekStart, offset);
    const start = zonedToUtc(day, hm(time));
    const lt = lessonTypes[type];
    return {
      id: fixtureId(300 + i),
      student_id: fixtureId(400),
      tutor_id: tutor.id,
      lesson_type_id: lt.id,
      starts_at: start.toISOString(),
      ends_at: new Date(start.getTime() + lt.minutes * 60_000).toISOString(),
      note: i === 0 ? FIXTURE_NOTE : '',
      status: start > now && i % 3 === 1 ? 'pending' : 'confirmed',
      created_at: now.toISOString(),
      cancel_window_hours: SETTINGS.cancel_window_hours,
      tutors: { display_name: FIXTURE_TUTOR_NAME, photo_url: avatarUrl(tutor.id), ...FIXTURE_CONTACT },
      lesson_types: { name: lt.name },
    };
  });
  // The my-bookings student: two upcoming lessons (confirmed first, so it can
  // be expanded by its status) and two past ones (one reviewable, one cancelled).
  const lessons = [[1, '17:00', 1, 'confirmed'], [3, '18:00', 0, 'pending'], [-6, '16:00', 1, 'confirmed'], [-2, '19:30', 2, 'cancelled']];
  const studentBookings = lessons.map(([offset, time, type, status], i) => {
    const start = zonedToUtc(addDays(today, offset), hm(time));
    const lt = lessonTypes[type];
    return {
      ...bookings[0],
      id: fixtureId(600 + i),
      student_id: learner.id,
      lesson_type_id: lt.id,
      starts_at: start.toISOString(),
      ends_at: new Date(start.getTime() + lt.minutes * 60_000).toISOString(),
      note: '',
      status,
      lesson_types: { name: lt.name },
    };
  });
  // The demo tutor is busy at 17:00 most days, so the slot grid shows a gap.
  const demo = demos[0];
  const busy = Array.from({ length: 30 }, (_, i) => addDays(today, i))
    .filter((_, i) => i % 3 !== 2)
    .map((day) => {
      const start = zonedToUtc(day, hm('17:00'));
      return { busy_from: start.toISOString(), busy_to: new Date(start.getTime() + 75 * 60_000).toISOString() };
    });
  const firstType = demoCalendar.lessonTypes[0];
  const searchDay = [1, 2, 3].map((i) => addDays(today, i)).find((day) => weekdayOf(day) <= 4);
  const bookable = Array.from({ length: demo.horizon_days }, (_, i) => addDays(today, i))
    .flatMap((day) =>
      computeSlots({
        day,
        now,
        lessonMinutes: firstType.minutes,
        rules: demoCalendar.rules,
        timeOff: [],
        busy: busy.map((b) => ({ start: b.busy_from, end: b.busy_to })),
        settings: demo,
      }),
    );
  if (bookable.length === 0) throw new Error('The demo tutor has no free slots; run npm run seed');
  return {
    today,
    nextWeek,
    weekStart,
    demo,
    demoCalendar,
    dashboardTutor: fixtureTutor(tutor.id, FIXTURE_TUTOR_NAME, 'approved'),
    pending: fixtureTutor(fixtureId(1), PENDING_NAME, 'pending'),
    calendars: {
      [demo.id]: { lesson_types: demoCalendar.lessonTypes, availability_rules: demoCalendar.rules, time_off: [] },
      [tutor.id]: { lesson_types: lessonTypes, availability_rules: rules, time_off: timeOff },
    },
    reviews: REVIEWS.map((r, i) => ({ id: fixtureId(500 + i), ...r, created_at: new Date(now - (i + 1) * 9 * 86_400_000).toISOString() })),
    bookings,
    studentBookings,
    busy,
    bookStart: bookable[0].toISOString(),
    bookType: firstType,
    // The first Sunday-Thursday after today (demo tutors work then), and the
    // tutors free that day: every other demo.
    searchDay,
    availableOnSearchDay: demos.filter((_, i) => i % 2 === 0).map((d) => d.id),
  };
}

// Quoted Postgres array literal, the form pgArrayLiteral emits for `cs` and `ov`.
function quotedPgArray(literal) {
  if (!literal.startsWith('{') || !literal.endsWith('}')) return null;
  const values = [];
  const body = literal.slice(1, -1);
  for (let i = 0; i < body.length; ) {
    if (body[i] !== '"') return null;
    let value = '';
    i += 1;
    while (i < body.length) {
      if (body[i] === '\\') {
        value += body[i + 1] ?? '';
        i += 2;
        continue;
      }
      if (body[i] === '"') break;
      value += body[i];
      i += 1;
    }
    if (body[i] !== '"') return null;
    i += 1;
    values.push(value);
    if (i === body.length) break;
    if (body[i] !== ',') return null;
    i += 1;
  }
  return values;
}

function matchesArrayFilter(values, raw) {
  const dot = raw.indexOf('.');
  if (dot < 0) return true;
  const op = raw.slice(0, dot);
  if (op !== 'ov' && op !== 'cs') return true;
  const list = quotedPgArray(raw.slice(dot + 1));
  if (!list) return false;
  return op === 'ov' ? values.some((v) => list.includes(v)) : list.every((v) => values.includes(v));
}

// Domain browse uses subjects=ov.{...}; subject, level and region chips use cs.
function matchesBrowseFilters(row, params) {
  for (const [column, field] of [
    ['subjects', 'subjects'],
    ['levels', 'levels'],
    ['regions', 'regions'],
  ]) {
    for (const raw of params.getAll(column)) {
      if (!matchesArrayFilter(row[field], raw)) return false;
    }
  }
  return true;
}

// Requests of users.waiting stay paused (in flight) until released, so the
// screen shows its loading state for as long as the shot needs.
const held = [];
let onHeld = () => {};

async function releaseHeld(cdp) {
  for (const requestId of held.splice(0)) {
    // A navigation may already have cancelled it.
    await cdp.send('Fetch.failRequest', { requestId, errorReason: 'Aborted' }).catch(() => {});
  }
}

async function serveFixtures(cdp, demos, fx, users) {
  const { tutor, waiting, learner } = users;
  const roles = new Map(Object.values(users).map((u) => [`eq.${u.id}`, u.role]));
  const cors = [
    { name: 'Access-Control-Allow-Origin', value: ORIGIN },
    { name: 'Access-Control-Allow-Headers', value: '*' },
    { name: 'Access-Control-Allow-Methods', value: 'GET, POST, OPTIONS' },
  ];
  const tutorsById = [...demos, fx.dashboardTutor];
  cdp.on('Fetch.requestPaused', async ({ requestId, request }) => {
    const { pathname, searchParams: params } = new URL(request.url);
    const id = params.get('id');
    const status = params.get('status');
    const tutorFilter = params.get('tutor_id')?.replace(/^eq\./, '');
    const offset = Number(params.get('offset') ?? 0);
    let rows;
    if (request.method === 'OPTIONS') {
      await cdp.send('Fetch.fulfillRequest', { requestId, responseCode: 204, responseHeaders: cors });
      return;
    }
    if (pathname.startsWith(AVATAR_PREFIX)) {
      const file = AVATAR_FILES.get(params.get('v'));
      if (!file) await cdp.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
      else {
        await cdp.send('Fetch.fulfillRequest', {
          requestId,
          responseCode: 200,
          responseHeaders: [{ name: 'Content-Type', value: 'image/jpeg' }],
          body: file.toString('base64'),
        });
      }
      return;
    }
    if (pathname === '/rest/v1/bookings' && params.get('student_id') === `eq.${waiting.id}`) {
      held.push(requestId);
      onHeld();
      return;
    }
    if (request.method === 'GET') {
      const table = pathname.replace('/rest/v1/', '');
      if (table === 'tutors') {
        if (id?.startsWith('eq.')) rows = tutorsById.filter((row) => id === `eq.${row.id}`);
        else if (status === 'eq.pending') rows = [fx.pending];
        else if (status === 'eq.approved') {
          const only = id?.startsWith('in.(') ? id.slice(4, -1).split(',') : null;
          const list = (only ? demos.filter((d) => only.includes(d.id)) : demos).filter((d) =>
            matchesBrowseFilters(d, params),
          );
          // Emulate an API cap below the requested page size.
          const limit = Math.min(3, Number(params.get('limit') ?? 3));
          rows = list.slice(offset, offset + limit);
        }
      }
      if (['lesson_types', 'availability_rules', 'time_off'].includes(table)) {
        if (tutorFilter) rows = fx.calendars[tutorFilter]?.[table] ?? [];
        else if (table === 'lesson_types' && id?.startsWith('eq.')) {
          rows = Object.values(fx.calendars).flatMap((c) => c.lesson_types).filter((t) => id === `eq.${t.id}`);
        }
      }
      // getMyRole asks for a single object, not an array.
      if (table === 'profiles' && roles.has(id) && params.get('select') === 'role') rows = { role: roles.get(id) };
      // Single tutor (eq.) or the confirmed tutors of a student (in.(...)).
      if (table === 'tutor_private' && tutorFilter) {
        rows = tutorFilter.includes(tutor.id) ? [{ tutor_id: tutor.id, payment_url: 'https://payboxapp.com/screenshot' }] : [];
      }
      if (table === 'reviews' && tutorFilter) rows = tutorFilter === fx.demo.id ? fx.reviews : [];
      if (table === 'bookings') {
        const student = params.get('student_id');
        if (student === `eq.${learner.id}`) rows = offset === 0 ? fx.studentBookings : [];
        else rows = offset === 0 && (!tutorFilter || tutorFilter === tutor.id) && !student ? fx.bookings : [];
      }
    }
    if (request.method === 'POST') {
      // Paged like the tutors list, with an emulated API cap of 3 rows.
      if (pathname === '/rest/v1/rpc/tutor_busy') {
        rows = fx.busy.slice(offset, offset + Math.min(3, Number(params.get('limit') ?? 3)));
      }
      if (pathname === '/rest/v1/rpc/tutors_available_on') rows = fx.availableOnSearchDay;
      if (pathname === '/rest/v1/rpc/my_reviewed_tutors') rows = [];
    }
    if (!rows) {
      await cdp.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
      return;
    }
    await cdp.send('Fetch.fulfillRequest', {
      requestId,
      responseCode: 200,
      responseHeaders: [...cors, { name: 'Content-Type', value: 'application/json' }],
      body: Buffer.from(JSON.stringify(rows)).toString('base64'),
    });
  });
  // Auth calls are not expected; failing them keeps the fixture sessions local.
  await cdp.send('Fetch.enable', {
    patterns: [
      { urlPattern: `${SUPABASE_URL}/rest/v1/*` },
      { urlPattern: `${SUPABASE_URL}/auth/v1/*` },
      { urlPattern: `${SUPABASE_URL}${AVATAR_PREFIX}*` },
    ],
  });
}
let chrome;
let closing;

function cleanup() {
  return closing ??= (async () => {
    try {
      await chrome?.close();
    } catch (error) {
      reportFailure(error);
    }
  })();
}

function reportFailure(error) {
  console.error(`Screenshots: ${error.message}`);
  process.exitCode ||= 1;
}

for (const [name, code] of [['SIGHUP', 129], ['SIGINT', 130], ['SIGTERM', 143]]) {
  process.on(name, () => {
    if (!process.exitCode) console.error(`Screenshots: interrupted by ${name}`);
    process.exitCode ||= code;
    stop.abort(new Error(`Interrupted by ${name}`));
    void cleanup();
  });
}
// Asynchronous cleanup must run before exit; exit itself is synchronous.
process.once('beforeExit', () => void cleanup());
process.once('exit', () => chrome?.kill('SIGKILL'));

try {
  mkdirSync(args.out, { recursive: true });
  const anon = anonClient();
  const { data: demos, error: demoError } = await anon
    .from('tutors')
    .select(
      'id, display_name, photo_url, bio, subjects, levels, regions, online, in_person, price_ils, status, is_demo, ' +
        'phone, email, whatsapp, buffer_min, horizon_days, min_notice_hours, cancel_window_hours, auto_confirm',
    )
    .eq('is_demo', true)
    .eq('status', 'approved')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false });
  if (demoError) throw new Error('Could not load real demo tutors');
  if (demos.length !== 13) throw new Error(`Expected 13 approved demo tutors, got ${demos.length}`);
  const [demo] = demos;
  if (!demo.photo_url || !demo.whatsapp) throw new Error('The first demo tutor has no photo or WhatsApp; run npm run seed');
  const [types, hours] = await Promise.all([
    anon.from('lesson_types').select('id, tutor_id, name, minutes, price_ils').eq('tutor_id', demo.id).order('minutes'),
    anon.from('availability_rules').select('id, tutor_id, weekday, start_min, end_min').eq('tutor_id', demo.id).order('weekday').order('start_min'),
  ]);
  if (types.error || hours.error || !types.data.length) throw new Error('Could not load the demo calendar; run npm run seed');
  const demoCalendar = { lessonTypes: types.data, rules: hours.data };

  signal.throwIfAborted();
  chrome = launchChrome();
  const cdp = await chrome.connect();
  const users = {
    student: fixtureUser(901, 'student'),
    tutor: fixtureUser(902, 'tutor'),
    adm: fixtureUser(903, 'admin'),
    waiting: fixtureUser(904, 'student'),
    learner: fixtureUser(905, 'student'),
  };
  const { adm, student, tutor, waiting, learner } = users;
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', VIEWPORT);

  const fx = buildFixtures(demos, demoCalendar, users);
  await serveFixtures(cdp, demos, fx, users);
  // The date as the filter sheet's day strip shows it.
  const [, searchMonth, searchDate] = fx.searchDay.split('-').map(Number);
  const searchLabel = `${searchDate}/${searchMonth}`;
  const [, weekEndMonth, weekEndDate] = addDays(fx.weekStart, 6).split('-').map(Number);
  const weekEndLabel = `${weekEndDate}/${weekEndMonth}`;
  const musicDemos = demos.filter((row) => row.subjects.some((s) => MUSIC_SUBJECTS.includes(s)));
  const academicDemo = demos.find((row) => !musicDemos.includes(row));
  if (musicDemos.length === 0 || !academicDemo) throw new Error('Expected academic and music demo tutors; run npm run seed');
  await shoot(cdp, '1-browse', { path: '', waitFor: [`נמצאו ${demos.length} מורים`, 'כל המקצועות', 'מתי שנוח', ...demos.map((row) => row.display_name)] });
  await shoot(cdp, 'v4-browse-music', {
    path: '',
    waitFor: ['כל המקצועות', 'מוזיקה', `נמצאו ${demos.length} מורים`],
    before: async () => {
      await tap(cdp, 'מוזיקה');
      await waitForText(cdp, [`נמצאו ${musicDemos.length} מורים`, ...musicDemos.map((row) => row.display_name)]);
      const leaked = await cdp.eval(`document.body.innerText.includes(${JSON.stringify(academicDemo.display_name)})`);
      if (leaked) throw new Error('Music filter still shows an academic tutor');
    },
    waitAfter: [`נמצאו ${musicDemos.length} מורים`, musicDemos[0].display_name],
  });
  await shoot(cdp, '2-tutor-profile', {
    path: `tutor?id=${demo.id}`,
    waitFor: [demo.display_name, '₪', 'ביקורות', 'יצירת קשר', 'שלחו הודעה בוואטסאפ'],
  });
  await shoot(cdp, 'v2-tutor-slots', {
    path: `tutor?id=${demo.id}`,
    waitFor: [demo.display_name, 'הזמנת שיעור'],
    // The slots live in the booking sheet behind the sticky CTA.
    before: () => tap(cdp, 'הזמנת שיעור'),
    waitAfter: ['בחירת מועד', 'שעון ישראל'],
  });
  await shoot(cdp, 'v2-booking-confirm', {
    path: `book?type=${fx.bookType.id}&start=${encodeURIComponent(fx.bookStart)}`,
    session: student.session,
    waitFor: ['אישור הזמנה', demo.display_name, fx.bookType.name],
  });
  await shoot(cdp, 'v2-tutor-week', {
    path: 'dashboard',
    session: tutor.session,
    waitFor: ['לוח מורה', 'הפרופיל מאושר ומוצג בחיפוש.', 'שבוע'],
    // The pending strip sits above the week grid; show both without scrolling.
    before: async () => {
      if (fx.nextWeek) await tap(cdp, 'הבא');
    },
    waitAfter: [weekEndLabel, 'ממתינות לאישור'],
    fullHeight: true,
  });
  await shoot(cdp, 'v2-availability', {
    path: 'availability',
    session: tutor.session,
    waitFor: ['שעות פעילות שבועיות', '16:00–19:00', 'שיעור כפול', 'כללי הזמנה'],
  });
  // The filter sheet with its day strip open and the live count on the button.
  await shoot(cdp, 'v2-search-date', {
    path: '',
    waitFor: [`נמצאו ${demos.length} מורים`, 'כל המקצועות'],
    before: async () => {
      await tap(cdp, 'כל המקצועות');
      await waitForText(cdp, ['אופן הלימוד', 'מחיר לשיעור', `הצגת ${demos.length} מורים`]);
      // Let the sheet finish rising so taps land where they were measured.
      await sleep(800, undefined, { signal });
      await tap(cdp, 'מתי');
      await waitForText(cdp, [searchLabel]);
      await tap(cdp, searchLabel);
    },
    waitAfter: [`הצגת ${fx.availableOnSearchDay.length} מורים`],
  });
  await shoot(cdp, 'v3-tutor-edit', {
    path: 'become-tutor',
    session: tutor.session,
    waitFor: ['פרופיל המורה שלי', 'החלפת תמונה', 'כלי נגינה', 'רמות נגינה', 'פרטי קשר (מוצגים לכולם)', 'זה גם מספר הוואטסאפ שלי'],
    fullHeight: true,
  });
  await shoot(cdp, '5-admin-pending', {
    path: 'admin',
    session: adm.session,
    waitFor: ['מורים ממתינים לאישור', PENDING_NAME, FIXTURE_NOTE],
  });
  // Upcoming lessons, the confirmed one expanded with payment and contact.
  await shoot(cdp, 'v5-my-bookings', {
    path: 'my-bookings',
    session: learner.session,
    waitFor: ['השיעורים שלי', 'השיעור הבא', 'קרובים (2)', 'עברו (2)', FIXTURE_TUTOR_NAME],
    before: () => tap(cdp, 'מאושר'),
    waitAfter: ['לתשלום ב-PayBox / Bit', 'ביטול השיעור', 'העברה למועד אחר'],
  });
  // The fixture student has no bookings (only the tutor's list has rows).
  await shoot(cdp, 'states-empty', {
    path: 'my-bookings',
    session: student.session,
    waitFor: ['השיעורים שלי', 'אין שיעורים קרובים.', 'מציאת מורה'],
  });
  // Captured while the bookings request is still paused, then released.
  const bookingsHeld = new Promise((resolve) => (onHeld = resolve));
  try {
    await shoot(cdp, 'states-loading', {
      path: 'my-bookings',
      session: waiting.session,
      waitFor: [],
      before: async () => {
        // Race handlers absorb the aborted timer's rejection.
        const timer = new AbortController();
        const timeout = sleep(20000, false, { signal: AbortSignal.any([signal, timer.signal]) });
        const held = await Promise.race([bookingsHeld.then(() => true), timeout]).finally(() => timer.abort());
        if (!held) throw new Error('my-bookings never requested its bookings');
        if (!(await cdp.eval(`!!document.querySelector('[role="progressbar"]')`))) {
          throw new Error('my-bookings shows no loading indicator');
        }
      },
    });
  } finally {
    onHeld = () => {};
    await releaseHeld(cdp);
  }
} catch (error) {
  if (!process.exitCode) reportFailure(signal.aborted ? signal.reason : error);
} finally {
  await cleanup();
}
