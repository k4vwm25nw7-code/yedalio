// Captures 390x844 @2x screenshots of the main screens with headless Chrome
// over raw CDP (Node's built-in WebSocket). Signed-in screens use throwaway
// users whose sessions are injected into localStorage; they are deleted at
// the end, even on failure.
//
// Usage: node scripts/screenshots.mjs [--url http://localhost:3000/yedalio/] [--out DIR]
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';

import { anonClient, cleanup, makeUsers } from '../tests/helpers.mjs';
import { SUPABASE_URL } from './lib/supabase-admin.mjs';

const { values: args } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:3000/yedalio/' },
    out: { type: 'string', default: '/workspace/apps/yedalio-screens' },
    chrome: { type: 'string', default: '/usr/bin/google-chrome' },
  },
});
const BASE = args.url.endsWith('/') ? args.url : `${args.url}/`;
const STORAGE_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;

class Cdp {
  #id = 0;
  #pending = new Map();
  constructor(ws) {
    this.ws = ws;
    ws.addEventListener('message', (e) => {
      const msg = JSON.parse(e.data);
      const p = this.#pending.get(msg.id);
      if (!p) return;
      this.#pending.delete(msg.id);
      if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
      else p.resolve(msg.result);
    });
  }
  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    return new Cdp(ws);
  }
  send(method, params = {}) {
    const id = ++this.#id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.#pending.set(id, { resolve, reject, method }));
  }
  async eval(expression) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.text);
    return result.value;
  }
}

async function launchChrome() {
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
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const res = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
  const target = await res.json();
  const cdp = await Cdp.connect(target.webSocketDebuggerUrl);
  const close = async () => {
    cdp.ws.close();
    const exited = new Promise((resolve) => proc.once('exit', resolve));
    proc.kill();
    await exited;
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  return { cdp, close };
}

async function waitForText(cdp, texts, timeoutMs = 20000) {
  const check = `(${JSON.stringify(texts)}).every((t) => document.body.innerText.includes(t))`;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await cdp.eval(check)) return;
    await sleep(250);
  }
  // Report only the route and missing markers: page text can hold private data.
  const missing = await cdp.eval(`(${JSON.stringify(texts)}).filter((t) => !document.body.innerText.includes(t))`);
  const route = await cdp.eval('location.pathname + location.search');
  throw new Error(`Timed out on ${route} waiting for: ${missing.join(', ')}`);
}

async function navigate(cdp, path) {
  await cdp.send('Page.navigate', { url: new URL(path, BASE).href });
}

async function shoot(cdp, name, { path, session, waitFor }) {
  await navigate(cdp, '');
  await waitForText(cdp, ['ידעליו']);
  await cdp.eval(
    session
      ? `localStorage.clear(); localStorage.setItem(${JSON.stringify(STORAGE_KEY)}, ${JSON.stringify(JSON.stringify(session))})`
      : 'localStorage.clear()',
  );
  await navigate(cdp, path);
  await waitForText(cdp, waitFor);
  await sleep(500);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const file = join(args.out, `${name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  console.log(`wrote ${file}`);
}

const PENDING_NAME = 'אורי גולן';
let chrome;
try {
  mkdirSync(args.out, { recursive: true });

  const [adm, student, tutor] = await makeUsers([
    ['admin'],
    ['student'],
    [
      'tutor',
      {
        display_name: 'מורה לצילום מסך',
        subjects: ['מתמטיקה', 'פיזיקה'],
        levels: ['בגרויות'],
        regions: ['מרכז'],
      },
    ],
    [
      'tutor',
      {
        display_name: PENDING_NAME,
        bio: 'מורה למתמטיקה ולפיזיקה, 6 שנות ניסיון.',
        subjects: ['מתמטיקה', 'פיזיקה'],
        levels: ['חטיבת ביניים', 'בגרויות'],
        regions: ['תל אביב', 'אונליין'],
      },
    ],
  ]);
  const { error: privateError } = await tutor.client.from('tutor_private').insert({
    tutor_id: tutor.id,
    payment_url: 'https://payboxapp.com/screenshot',
    email: tutor.email,
  });
  if (privateError) throw privateError;
  const { error: approveError } = await adm.client.rpc('admin_set_tutor_status', {
    p_tutor_id: tutor.id,
    p_status: 'approved',
  });
  if (approveError) throw approveError;
  const note = 'היי, אשמח לשיעור הכנה לבגרות 5 יחידות במתמטיקה.';
  const { error: bookingError } = await student.client.from('bookings').insert({
    student_id: student.id,
    tutor_id: tutor.id,
    starts_at: new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString(),
    note,
  });
  if (bookingError) throw bookingError;

  const { data: demo, error: demoError } = await anonClient()
    .from('tutors')
    .select('id, display_name')
    .eq('is_demo', true)
    .order('created_at')
    .limit(1)
    .single();
  if (demoError) throw demoError;

  chrome = await launchChrome();
  const { cdp } = chrome;
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
  });

  await shoot(cdp, '1-browse', { path: '', waitFor: ['נמצאו', 'אזור', '(דמו)'] });
  await shoot(cdp, '2-tutor-profile', { path: `tutor?id=${demo.id}`, waitFor: [demo.display_name, '₪'] });
  await shoot(cdp, '3-booking-form', {
    path: `book?id=${demo.id}`,
    session: student.session,
    waitFor: [`עם ${demo.display_name}`],
  });
  await shoot(cdp, '4-tutor-dashboard', {
    path: 'dashboard',
    session: tutor.session,
    waitFor: ['בקשות לשיעורים', note],
  });
  await shoot(cdp, '5-admin-pending', {
    path: 'admin',
    session: adm.session,
    waitFor: ['מורים ממתינים לאישור', PENDING_NAME],
  });
} finally {
  try {
    await chrome?.close();
  } finally {
    await cleanup();
  }
}
