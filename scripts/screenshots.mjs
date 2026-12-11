// Captures 390x844 @2x screenshots of the main screens with headless Chrome
// over raw CDP (Node's built-in WebSocket). Signed-in screens use throwaway
// users (never approved) whose sessions are injected only into trusted
// origins. Chrome and the users are cleaned up on completion or interruption.
// Browser REST reads use real demo tutors and local dashboard/admin fixtures.
//
// Usage: node scripts/screenshots.mjs [--url http://localhost:3000/yedalio/] [--out DIR]
import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';

import { adminClient, anonClient, signInAs, SUPABASE_URL } from './lib/supabase-admin.mjs';

const { values: args } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:3000/yedalio/' },
    out: { type: 'string', default: '/workspace/apps/yedalio-screens' },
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
  const profile = mkdtempSync(join(tmpdir(), 'yedalio-chrome-'));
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

async function navigate(cdp, path) {
  const { errorText } = await cdp.send('Page.navigate', { url: new URL(path, BASE).href });
  if (errorText) throw new Error('Chrome could not navigate to the screenshot page');
}

async function shoot(cdp, name, { path, session, waitFor }) {
  await navigate(cdp, '');
  await waitForText(cdp, ['ידעליו']);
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
  await sleep(500, undefined, { signal });
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const file = join(args.out, `${name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  console.log(`wrote ${file}`);
}

// The dashboard and admin show examples, never real booking notes.
const PENDING_NAME = 'אורי גולן';
const FIXTURE_TUTOR_NAME = 'מורה לצילום מסך';
const FIXTURE_NOTE = 'היי, אשמח לשיעור הכנה לבגרות 5 יחידות במתמטיקה.';
const TUTOR_FIELDS = {
  display_name: FIXTURE_TUTOR_NAME,
  photo_url: null,
  bio: 'מורה למתמטיקה ולפיזיקה, 6 שנות ניסיון.',
  subjects: ['מתמטיקה', 'פיזיקה'],
  levels: ['חטיבת ביניים', 'בגרויות'],
  regions: ['תל אביב', 'אונליין'],
  online: true,
  in_person: true,
  price_ils: 150,
};
const pendingTutor = (id, name) => ({
  ...TUTOR_FIELDS, id, display_name: name, status: 'pending', is_demo: false,
});

// Only our throwaway users' role lookups can reach the live REST API.
async function serveFixtures(cdp, demos, { adm, student, tutor }) {
  const users = [adm.id, student.id, tutor.id].map((id) => `eq.${id}`);
  const pending = pendingTutor('00000000-0000-4000-8000-000000000001', PENDING_NAME);
  const dashboardTutor = pendingTutor(tutor.id, FIXTURE_TUTOR_NAME);
  const booking = {
    id: '00000000-0000-4000-8000-000000000002',
    student_id: student.id,
    tutor_id: tutor.id,
    starts_at: new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString(),
    note: FIXTURE_NOTE,
    status: 'requested',
    created_at: new Date().toISOString(),
    tutors: { display_name: FIXTURE_TUTOR_NAME },
  };
  const cors = [
    { name: 'Access-Control-Allow-Origin', value: ORIGIN },
    { name: 'Access-Control-Allow-Headers', value: '*' },
    { name: 'Access-Control-Allow-Methods', value: 'GET, OPTIONS' },
  ];
  cdp.on('Fetch.requestPaused', async ({ requestId, request }) => {
    const { pathname, searchParams: params } = new URL(request.url);
    const id = params.get('id');
    const status = params.get('status');
    const offset = Number(params.get('offset') ?? 0);
    let rows;
    if (request.method === 'OPTIONS') {
      await cdp.send('Fetch.fulfillRequest', { requestId, responseCode: 204, responseHeaders: cors });
      return;
    }
    if (request.method === 'GET') {
      if (pathname === '/rest/v1/profiles' && users.includes(id) && params.get('select') === 'role') {
        await cdp.send('Fetch.continueRequest', { requestId });
        return;
      }
      if (pathname === '/rest/v1/tutors') {
        if (id) rows = [...demos, dashboardTutor].filter((row) => id === `eq.${row.id}`);
        else if (status === 'eq.pending') rows = [pending];
        else if (status === 'eq.approved') {
          // Emulate an API cap below the requested page size.
          const limit = Math.min(3, Number(params.get('limit') ?? 3));
          rows = demos.slice(offset, offset + limit);
        }
      }
      if (pathname === '/rest/v1/bookings') {
        const tutorFilter = params.get('tutor_id');
        rows = offset === 0 && (!tutorFilter || tutorFilter === `eq.${tutor.id}`) ? [booking] : [];
      }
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
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: `${SUPABASE_URL}/rest/v1/*` }] });
}
// Exclusive to screenshots. The old test-<role> prefix was shared with RLS,
// so it is not safe for a screenshot sweep.
const SCREENSHOT_EMAIL = /^test-screenshot-(admin|student|tutor)-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}@example\.com$/;
const created = new Set();
let admin;
let chrome;
let creating;
let closing;

async function findScreenshotUsers() {
  const ids = [];
  // Collect before deleting, so later pages do not shift under the scan.
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw new Error(`Could not list screenshot users (HTTP ${error.status ?? 'unknown'})`);
    for (const user of data.users) if (SCREENSHOT_EMAIL.test(user.email ?? '')) ids.push(user.id);
    if (data.users.length < 100) return ids;
  }
}

async function deleteUsers(ids) {
  let failures = 0;
  for (const id of ids) {
    try {
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error && error.status !== 404) failures++;
      else created.delete(id);
    } catch {
      failures++;
    }
  }
  if (failures) throw new Error(`Failed to delete ${failures} screenshot users`);
}

async function makeUser(role) {
  signal.throwIfAborted();
  const email = `test-screenshot-${role}-${randomUUID()}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (error) throw new Error(`Could not create screenshot ${role} (HTTP ${error.status ?? 'unknown'})`);
  const id = data.user.id;
  created.add(id);
  signal.throwIfAborted();
  if (role === 'admin') {
    const { error } = await admin.from('profiles').update({ role }).eq('id', id);
    if (error) throw new Error('Could not set screenshot admin role');
  }
  let auth;
  try {
    auth = await signInAs(admin, email);
  } catch {
    throw new Error(`Could not sign in as screenshot ${role}`);
  }
  signal.throwIfAborted();
  if (role === 'tutor') {
    const { error } = await auth.client.from('tutors').insert({ id, ...TUTOR_FIELDS });
    if (error) throw new Error('Could not create pending screenshot tutor');
  }
  return { id, session: auth.session };
}

async function makeScreenshotUsers() {
  const student = await makeUser('student');
  const tutor = await makeUser('tutor');
  const adm = await makeUser('admin');
  return { student, tutor, adm };
}

function cleanup() {
  return closing ??= (async () => {
    const results = await Promise.allSettled([
      chrome?.close(),
      (async () => {
        if (!creating) return;
        // A signal can arrive while a create request is still in flight.
        // Let it settle before looking up or deleting users.
        const [creation] = await Promise.allSettled([creating]);
        try {
          if (creation.status === 'rejected') {
            for (const id of await findScreenshotUsers()) created.add(id);
          }
        } finally {
          const count = created.size;
          await deleteUsers(created);
          console.log(`Deleted ${count} screenshot users`);
        }
      })(),
    ]);
    for (const result of results) {
      if (result.status === 'rejected') reportFailure(result.reason);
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
  admin = adminClient();
  const leftovers = await findScreenshotUsers();
  await deleteUsers(leftovers);
  console.log(`Removed ${leftovers.length} leftover screenshot users`);
  signal.throwIfAborted();
  mkdirSync(args.out, { recursive: true });
  const { data: demos, error: demoError } = await anonClient()
    .from('tutors')
    .select('id, display_name, photo_url, bio, subjects, levels, regions, online, in_person, price_ils, status, is_demo')
    .eq('is_demo', true)
    .eq('status', 'approved')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false });
  if (demoError) throw new Error('Could not load real demo tutors');
  if (demos.length !== 9) throw new Error(`Expected 9 approved demo tutors, got ${demos.length}`);
  const [demo] = demos;

  signal.throwIfAborted();
  chrome = launchChrome();
  const cdp = await chrome.connect();
  creating = makeScreenshotUsers();
  const users = await creating;
  const { adm, student, tutor } = users;
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
  });

  await serveFixtures(cdp, demos, users);
  await shoot(cdp, '1-browse', { path: '', waitFor: ['נמצאו 9 מורים', ...demos.map((row) => row.display_name)] });
  await shoot(cdp, '2-tutor-profile', { path: `tutor?id=${demo.id}`, waitFor: [demo.display_name, '₪'] });
  await shoot(cdp, '3-booking-form', {
    path: `book?id=${demo.id}`,
    session: student.session,
    waitFor: [`עם ${demo.display_name}`],
  });
  await shoot(cdp, '4-tutor-dashboard', {
    path: 'dashboard',
    session: tutor.session,
    waitFor: ['הפרופיל ממתין לאישור מנהל.', 'בקשות לשיעורים', FIXTURE_NOTE],
  });
  await shoot(cdp, '5-admin-pending', {
    path: 'admin',
    session: adm.session,
    waitFor: ['מורים ממתינים לאישור', PENDING_NAME, FIXTURE_NOTE],
  });
} catch (error) {
  if (!process.exitCode) reportFailure(signal.aborted ? signal.reason : error);
} finally {
  await cleanup();
}
