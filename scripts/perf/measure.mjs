#!/usr/bin/env node
/**
 * Performance check of the web app (story 11). It serves the built app
 * (`apps/web/dist`), opens it in headless Edge or Chrome with the CPU slowed
 * down (4× by default, like a modest laptop) and measures what a person feels:
 *
 * - the JavaScript the start screen downloads before it can be used;
 * - opening a board of 200 cards from the start screen (time and longest task);
 * - dragging a card across the board (frames per second and longest task);
 * - the main thread on the start screen while nobody touches it, and with the
 *   tab hidden (the duck pond must stop).
 *
 * Usage (after `npm run build -w @devbord/web`):
 *   node scripts/perf/measure.mjs [--cpu 4] [--cards 200] [--runs 3] [--json out.json]
 *   node scripts/perf/measure.mjs --runs 1 --profile out   (CPU profiles: out-open/out-drag.cpuprofile)
 *   node scripts/perf/measure.mjs --runs 1 --trace out     (time per browser task: style, layout, paint…)
 *   BROWSER=/path/to/chrome node scripts/perf/measure.mjs
 *
 * It only uses Node (>= 22, for the global WebSocket) and the browser's
 * DevTools protocol, so it needs no extra packages. Each run uses a fresh,
 * temporary browser profile: nothing touches your own boards.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Targets from the definition of done of story 11. */
const TARGETS = {
  mainChunkKb: 400,
  openBoardLongestMs: 100,
  dragFps: 55,
  hiddenBusyMsPerS: 5,
};

const args = parseArgs(process.argv.slice(2));
const CPU = Number(args.cpu ?? 4);
const CARDS = Number(args.cards ?? 200);
const RUNS = Number(args.runs ?? 3);
const DIST = path.resolve(ROOT, args.dist ?? 'apps/web/dist');
const PROFILE = args.profile ? path.resolve(args.profile) : null;
const TRACE = args.trace ? path.resolve(args.trace) : null;

/** Runs `step` and, with --profile, saves its CPU profile as <prefix>-<name>.cpuprofile. */
async function profiled(page, name, step) {
  if (TRACE) return traced(page, name, step);
  if (!PROFILE) return step();
  await page.send('Profiler.enable');
  await page.send('Profiler.setSamplingInterval', { interval: 200 });
  await page.send('Profiler.start');
  const result = await step();
  const { profile } = await page.send('Profiler.stop');
  fs.writeFileSync(`${PROFILE}-${name}.cpuprofile`, JSON.stringify(profile));
  return result;
}

function parseArgs(list) {
  const out = {};
  for (let i = 0; i < list.length; i++) {
    if (list[i].startsWith('--')) out[list[i].slice(2)] = list[i + 1];
  }
  return out;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Runs `step` while tracing and prints the main thread's time per kind of task. */
async function traced(page, name, step) {
  const events = [];
  const onMessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method === 'Tracing.dataCollected') events.push(...m.params.value);
  };
  page.ws.addEventListener('message', onMessage);
  const done = new Promise((resolve) =>
    page.ws.addEventListener('message', (e) => {
      if (JSON.parse(e.data).method === 'Tracing.tracingComplete') resolve();
    }),
  );
  await page.send('Tracing.start', {
    categories: 'devtools.timeline,disabled-by-default-devtools.timeline',
    transferMode: 'ReportEvents',
  });
  const result = await step();
  await page.send('Tracing.end');
  await done;
  page.ws.removeEventListener('message', onMessage);
  const kinds = [
    'UpdateLayoutTree',
    'Layout',
    'PrePaint',
    'Paint',
    'Layerize',
    'FunctionCall',
    'EventDispatch',
    'TimerFire',
    'FireAnimationFrame',
    'ParseHTML',
    'EvaluateScript',
    'v8.compile',
  ];
  const totals = {};
  for (const e of events)
    if (e.ph === 'X' && kinds.includes(e.name))
      totals[e.name] = (totals[e.name] ?? 0) + e.dur / 1000;
  fs.writeFileSync(`${TRACE}-${name}.json`, JSON.stringify(events));
  console.log(
    `trace ${name}:`,
    Object.entries(totals)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${v.toFixed(0)} ms`)
      .join(', '),
  );
  return result;
}

// ---------------------------------------------------------------------------
// Static server for the built app (no compression: sizes are the real bytes).

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

function serve(dir) {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.join(dir, url === '/' ? 'index.html' : url);
    if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(dir, 'index.html');
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })),
  );
}

// ---------------------------------------------------------------------------
// Browser and DevTools protocol.

function findBrowser() {
  if (process.env.BROWSER) return process.env.BROWSER;
  const candidates = {
    win32: [
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
    ],
    darwin: [
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ],
    linux: ['/usr/bin/microsoft-edge', '/usr/bin/google-chrome', '/usr/bin/chromium'],
  }[process.platform];
  const found = (candidates ?? []).find((p) => fs.existsSync(p));
  if (!found) throw new Error('No Edge or Chrome found: set BROWSER to its path.');
  return found;
}

async function launch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'duckbord-perf-'));
  const proc = spawn(
    findBrowser(),
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--window-size=1366,768',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  // The browser writes the port it picked into the profile.
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await wait(100);
  const port = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]);
  const close = async () => {
    const exited = new Promise((r) => proc.once('exit', r));
    proc.kill();
    await exited;
    try {
      // Helper processes may hold the profile a moment longer: retry, then give up.
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch {
      console.warn(`Could not delete the temporary profile ${profile}`);
    }
  };
  return { port, close };
}

async function connect(port, targetId) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = list.find((t) => (targetId ? t.id === targetId : t.type === 'page'));
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = ++id;
      pending.set(n, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result)));
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  /** Runs `fn(arg)` in the page and returns its (awaited) result. */
  const run = async (fn, arg) => {
    const r = await send('Runtime.evaluate', {
      expression: `(${fn})(${JSON.stringify(arg ?? null)})`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval');
    return r.result.value;
  };
  return { ws, send, run, targetId: page.id };
}

// ---------------------------------------------------------------------------
// Test board: 5 columns, labels, dates and checklists, like a busy real board.

function testBoard(cards) {
  const now = new Date();
  const iso = (days) => new Date(now.getTime() + days * 86_400_000).toISOString();
  const day = (days) => iso(days).slice(0, 10);
  const labels = ['Urgente', 'Diseño', 'Backend', 'Cliente', 'Bug'].map((name, i) => ({
    id: `label-${i}`,
    name,
    color: ['red', 'blue', 'green', 'orange', 'purple'][i],
  }));
  const columns = ['Ideas', 'Por hacer', 'En curso', 'Revisión', 'Hecho'].map((title, i) => ({
    id: `col-${i}`,
    title,
    cards: [],
  }));
  for (let i = 0; i < cards; i++) {
    columns[i % columns.length].cards.push({
      id: `card-${i}`,
      number: i + 1,
      title: `Tarea ${i + 1}: revisar el flujo de pago y los textos de la pantalla ${i % 7}`,
      description: 'Descripción con **markdown** y una lista:\n- uno\n- dos',
      labelIds: [labels[i % 5].id, ...(i % 3 === 0 ? [labels[(i + 2) % 5].id] : [])],
      priority: ['high', 'medium', 'low', null][i % 4],
      storyPoints: [1, 2, 3, 5, 8, null][i % 6],
      dueDate: i % 2 ? day((i % 20) - 5) : null,
      checklist: Array.from({ length: i % 4 }, (_, j) => ({
        id: `check-${i}-${j}`,
        text: `Paso ${j + 1}`,
        done: j % 2 === 0,
      })),
      createdAt: iso(-30),
      updatedAt: iso(-(i % 20)),
      movedAt: iso(-(i % 20)),
    });
  }
  return {
    id: 'perf-board',
    name: 'Rendimiento',
    profile: 'technical',
    labels,
    columns,
    createdAt: iso(-30),
    updatedAt: iso(-1),
  };
}

// ---------------------------------------------------------------------------
// Measurements. Page functions run inside the browser.

/**
 * Records long tasks (> 50 ms) from the start of every document, and gives
 * the longest one still running at or after a moment.
 */
const LONG_TASKS = `
  window.__long = [];
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) window.__long.push([e.startTime, e.duration]);
  }).observe({ type: 'longtask', buffered: true });
  window.__longestSince = (since) =>
    Math.max(0, ...window.__long.filter(([s, d]) => s + d >= since).map(([, d]) => d));
`;

async function seed(page, url, board) {
  await page.send('Page.navigate', { url });
  // Wait until the app has created its database, then put the board in it.
  await page.run(async () => {
    for (let i = 0; i < 100; i++) {
      if ((await indexedDB.databases()).some((d) => d.name === 'devbord')) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('The app did not create its database');
  });
  await page.run(async (b) => {
    localStorage.setItem(
      'devbord:prefs',
      JSON.stringify({ onboarded: true, profile: 'technical', lastSkin: 'default' }),
    );
    localStorage.setItem('devbord:lang', 'es');
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('devbord');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('boards', 'readwrite');
      tx.objectStore('boards').put(b);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, board);
}

async function initialJs(page, url) {
  await page.send('Page.navigate', { url });
  await page.run(async () => {
    for (let i = 0; i < 200 && !document.querySelector('a[href$="/b/perf-board"]'); i++)
      await new Promise((r) => setTimeout(r, 50));
    // Counted when the boards are on screen: what is fetched later in the
    // background (the board screen) does not hold the start screen back.
    await new Promise((r) => setTimeout(r, 300));
  });
  return page.run(() => {
    const scripts = performance
      .getEntriesByType('resource')
      .filter((e) => e.name.endsWith('.js'))
      .map((e) => ({ name: e.name.split('/').pop(), bytes: e.decodedBodySize }));
    const main = scripts.find((s) => /^index-.*\.js$/.test(s.name));
    return {
      totalKb: scripts.reduce((n, s) => n + s.bytes, 0) / 1000,
      mainKb: (main?.bytes ?? 0) / 1000,
      files: scripts.length,
    };
  });
}

/** Main-thread busy time per second over `ms` (DevTools `TaskDuration`). */
async function busyPerSecond(page, ms) {
  const metric = async () =>
    (await page.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration')
      .value;
  const a = await metric();
  await wait(ms);
  return ((await metric()) - a) * 1000 * (1000 / ms);
}

async function openBoard(page, cards) {
  return page.run(
    async ({ cards }) => {
      const link = document.querySelector('a[href$="/b/perf-board"]');
      const t0 = performance.now();
      link.click();
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      while (document.querySelectorAll('.kb-card').length < cards) await frame();
      await frame();
      const t1 = performance.now();
      // A task that starts while the board renders may still be running.
      await new Promise((r) => setTimeout(r, 300));
      return {
        ms: t1 - t0,
        longestMs: window.__longestSince(t0),
        // Style, layout and drag measuring grow with it; unlike times, it does not depend on load.
        nodes: document.getElementsByTagName('*').length,
      };
    },
    { cards },
  );
}

async function drag(page) {
  const box = await page.run(() => {
    const card = document.querySelector('.kb-col .kb-card');
    const cols = [...document.querySelectorAll('.kb-col')];
    const r = card.getBoundingClientRect();
    const to = cols[Math.min(3, cols.length - 1)].getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + 20, toX: to.x + to.width / 2, toY: to.y + 200 };
  });
  const mouse = (type, x, y) =>
    page.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });
  await page.run(() => {
    window.__frames = 0;
    window.__dragStart = performance.now();
    const count = () => {
      window.__frames++;
      if (window.__counting) requestAnimationFrame(count);
    };
    window.__counting = true;
    requestAnimationFrame(count);
  });
  await mouse('mousePressed', box.x, box.y);
  await mouse('mouseMoved', box.x + 12, box.y + 4);
  const steps = 60;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await mouse('mouseMoved', box.x + (box.toX - box.x) * t, box.y + (box.toY - box.y) * t);
    await wait(30);
  }
  const result = await page.run(() => {
    window.__counting = false;
    const s = (performance.now() - window.__dragStart) / 1000;
    return { fps: window.__frames / s, longestMs: window.__longestSince(window.__dragStart) };
  });
  await mouse('mouseReleased', box.toX, box.toY);
  await wait(500);
  return result;
}

async function hiddenBusy(page, browserPort) {
  // Open another tab in front: the start screen's tab becomes hidden.
  const { targetId } = await page.send('Target.createTarget', { url: 'about:blank' });
  await wait(1500);
  const hidden = await page.run(() => document.visibilityState);
  const busy = await busyPerSecond(page, 3000);
  const other = await connect(browserPort, targetId);
  await other.send('Page.close').catch(() => {});
  other.ws.close();
  return { hidden: hidden === 'hidden', busy };
}

// ---------------------------------------------------------------------------

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

async function once() {
  const { server, port } = await serve(DIST);
  const browser = await launch();
  try {
    const page = await connect(browser.port);
    await page.send('Page.enable');
    await page.send('Performance.enable');
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 1366,
      height: 768,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: LONG_TASKS });
    const url = `http://127.0.0.1:${port}/`;
    await seed(page, url, testBoard(CARDS));
    await page.send('Emulation.setCPUThrottlingRate', { rate: CPU });
    const js = await initialJs(page, url);
    // After the board screen has been fetched in the background (2 s after start).
    await wait(2500);
    const homeBusy = await profiled(page, 'home', () => busyPerSecond(page, 3000));
    const hidden = await hiddenBusy(page, browser.port);
    const open = await profiled(page, 'open', () => openBoard(page, CARDS));
    await wait(1000);
    const dragged = await profiled(page, 'drag', () => drag(page));
    page.ws.close();
    return { js, homeBusy, hidden, open, dragged };
  } finally {
    await browser.close();
    server.close();
  }
}

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error(`No build in ${DIST}: run "npm run build -w @devbord/web" first.`);
  process.exit(1);
}

const runs = [];
for (let i = 0; i < RUNS; i++) runs.push(await once());
const pick = (f) => median(runs.map(f));
const result = {
  cpuSlowdown: CPU,
  cards: CARDS,
  runs: RUNS,
  initialJsKb: pick((r) => r.js.totalKb),
  initialJsFiles: pick((r) => r.js.files),
  mainChunkKb: pick((r) => r.js.mainKb),
  homeBusyMsPerS: pick((r) => r.homeBusy),
  hiddenTab: runs.every((r) => r.hidden.hidden),
  hiddenBusyMsPerS: pick((r) => r.hidden.busy),
  boardNodes: pick((r) => r.open.nodes),
  openBoardMs: pick((r) => r.open.ms),
  openBoardLongestMs: pick((r) => r.open.longestMs),
  dragFps: pick((r) => r.dragged.fps),
  dragLongestMs: pick((r) => r.dragged.longestMs),
};

const ok = (pass) => (pass ? 'ok ' : 'NO ');
const n = (v, d = 0) => v.toFixed(d);
console.log(`DuckBord performance · CPU ${CPU}× slower · ${CARDS} cards · median of ${RUNS}`);
console.log(
  `  JS until it shows       ${n(result.initialJsKb)} kB in ${result.initialJsFiles} files`,
);
console.log(
  `${ok(result.mainChunkKb < TARGETS.mainChunkKb)}main chunk              ${n(result.mainChunkKb)} kB (target < ${TARGETS.mainChunkKb})`,
);
console.log(`  start screen, idle       ${n(result.homeBusyMsPerS, 1)} ms busy per second`);
console.log(
  `${ok(result.hiddenTab && result.hiddenBusyMsPerS < TARGETS.hiddenBusyMsPerS)}start screen, hidden tab ${n(result.hiddenBusyMsPerS, 1)} ms busy per second (target < ${TARGETS.hiddenBusyMsPerS}${result.hiddenTab ? '' : '; the tab did not hide'})`,
);
console.log(`  DOM nodes on the board   ${result.boardNodes}`);
console.log(`  open the board           ${n(result.openBoardMs)} ms`);
console.log(
  `${ok(result.openBoardLongestMs < TARGETS.openBoardLongestMs)}  longest task           ${n(result.openBoardLongestMs)} ms (target < ${TARGETS.openBoardLongestMs})`,
);
console.log(
  `${ok(result.dragFps >= TARGETS.dragFps)}drag a card              ${n(result.dragFps)} fps (target >= ${TARGETS.dragFps})`,
);
console.log(`    longest task           ${n(result.dragLongestMs)} ms`);
if (args.json) fs.writeFileSync(path.resolve(args.json), JSON.stringify(result, null, 2) + '\n');
