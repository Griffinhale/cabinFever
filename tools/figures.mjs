#!/usr/bin/env node
// Regenerate the figures in README.md and docs/gallery.md.
//
// Drives a headless browser over WebDriver BiDi, plays a fixed gesture script
// against every prototype at a fixed RNG seed, and screenshots the settled
// composition. No npm dependencies: Node 22 ships a WebSocket client, and
// Firefox ships the BiDi endpoint.
//
//   node tools/figures.mjs                 # all prototypes -> docs/images/
//   node tools/figures.mjs density-fluid   # just the ones whose name matches
//
// Env: BROWSER=/path/to/firefox  SEED=20260508  OUT=docs/images

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(ROOT, process.env.OUT || 'docs/images');
const SEED = Number(process.env.SEED || 20260508);
const BROWSER = process.env.BROWSER || 'firefox';
const PORT = Number(process.env.PORT || 8123);
const DEBUG_PORT = Number(process.env.DEBUG_PORT || 9333);
const VIEW = { width: 1280, height: 800 };

// ---------------------------------------------------------------------------
// The gesture script. One shared sequence so the twelve figures are comparable:
// the same drops in the same places at the same seed, and the same two rake
// strokes wherever the prototype documents raking. Coordinates are fractions of
// the viewport and stay clear of the top toolbar and the corner hit zones,
// which cycle the palette or reset the surface.
// ---------------------------------------------------------------------------
const DROPS = [
  [0.30, 0.36, 1000], [0.44, 0.30, 780],  [0.58, 0.38, 1050],
  [0.72, 0.32, 700],  [0.35, 0.55, 950],  [0.51, 0.60, 880],
  [0.67, 0.56, 1000], [0.80, 0.64, 640],  [0.45, 0.76, 820],
];
// Two overlapping passes in opposite directions: the overlap tests what a
// second pass does to the first one's marks, and the short extent leaves clean
// settled pigment above and below for comparison in the same figure.
const RAKES = [
  [[0.32, 0.50], [0.74, 0.52]],
  [[0.74, 0.60], [0.32, 0.58]],
];
const HOLD_STEPS = 8;       // pointer drift samples during a press
const HOLD_DRIFT_PX = 7;    // radius of that drift, about a steady hand
const RAKE_STEPS = 44;      // sample density along the stroke
const RAKE_STEP_MS = 35;    // ~1.5s per pass, slow enough for the comb to bite

// rake: the prototype documents shift-drag combing (see its README Controls).
const PROTOTYPES = [
  { dir: 'marbling-radial-boundary',        rake: false },
  { dir: 'marbling-raster-ownership',       rake: false },
  { dir: 'marbling-shader-sdf',             rake: false },
  { dir: 'marbling-particle-displacement',  rake: false },
  { dir: 'marbling-metaball-pools',         rake: true  },
  { dir: 'marbling-boundary-relaxation',    rake: false },
  { dir: 'marbling-density-eulerian',       rake: true  },
  { dir: 'marbling-density-particles',      rake: true  },
  { dir: 'marbling-density-hybrid',         rake: true  },
  { dir: 'marbling-density-fluid',          rake: true  },
  { dir: 'marbling-density-voronoi',        rake: true  },
  { dir: 'marbling-density-sdf',            rake: true  },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const px = ([fx, fy]) => [Math.round(fx * VIEW.width), Math.round(fy * VIEW.height)];

// --- static file server over the repo -------------------------------------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const memory = new Map(); // in-memory routes, for pages we generate rather than store

function serve() {
  const server = createServer(async (req, res) => {
    let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (memory.has(rel)) {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(memory.get(rel));
      return;
    }
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT) || !existsSync(file)) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(await readFile(file));
  });
  return new Promise((ok) => server.listen(PORT, '127.0.0.1', () => ok(server)));
}

// --- WebDriver BiDi client -------------------------------------------------
class Bidi {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); ws.onmessage = (e) => this.#recv(e.data); }
  #recv(raw) {
    const msg = JSON.parse(raw);
    const p = this.pending.get(msg.id);
    if (!p) return;
    this.pending.delete(msg.id);
    if (msg.type === 'error') p.reject(new Error(`${msg.error}: ${msg.message}`));
    else p.resolve(msg.result);
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

async function launch() {
  const profile = await mkdtemp(path.join(tmpdir(), 'cabinfever-figures-'));
  // marbling-shader-sdf needs WebGL or it silently takes its 2D fallback path,
  // which is not the figure we want. Force the software backend on.
  await writeFile(path.join(profile, 'user.js'), [
    'user_pref("webgl.disabled", false);',
    'user_pref("webgl.force-enabled", true);',
    'user_pref("gfx.webrender.software", true);',
    'user_pref("webgl.out-of-process", false);',
  ].join('\n'));
  const proc = spawn(BROWSER, [
    '--headless', '--no-remote', '--profile', profile,
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--window-size=${VIEW.width},${VIEW.height}`, 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  const url = await new Promise((resolve, reject) => {
    let buf = '';
    const onData = (chunk) => {
      buf += chunk;
      const m = buf.match(/WebDriver BiDi listening on (ws:\/\/\S+)/);
      if (m) resolve(m[1]);
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.on('exit', (code) => reject(new Error(`${BROWSER} exited (${code}) before BiDi came up:\n${buf}`)));
    setTimeout(() => reject(new Error(`timed out waiting for BiDi on ${BROWSER}`)), 30000);
  });

  const ws = new WebSocket(`${url}/session`);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('BiDi websocket refused')); });
  const bidi = new Bidi(ws);
  const session = await bidi.send('session.new', { capabilities: { alwaysMatch: { webSocketUrl: true } } });
  const { browserName, browserVersion } = session.capabilities;
  const { contexts } = await bidi.send('browsingContext.getTree', {});
  return { proc, profile, bidi, context: contexts[0].context, browser: `${browserName} ${browserVersion}` };
}

// Deterministic Math.random, installed before any page script runs. p5's
// random() and noise() both draw from it when no explicit seed is set, so the
// whole sketch replays. Frame timing is still wall-clock, so figures are
// stable rather than bit-identical.
const PRELOAD = `() => {
  let s = SEED >>> 0;
  Math.random = () => {
    s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}`.replace('SEED', String(SEED));

// Every prototype claims to become static once its drops stop growing, but they
// take very different amounts of time to get there. Rather than guess, shoot
// frames until two in a row are identical.
async function settle(bidi, context, maxMs = 25000) {
  const shot = async () => createHash('sha1')
    .update((await bidi.send('browsingContext.captureScreenshot', { context })).data).digest('hex');
  let prev = await shot();
  for (let waited = 0; waited < maxMs; waited += 900) {
    await sleep(900);
    const now = await shot();
    if (now === prev) return waited;
    prev = now;
  }
  return maxMs;
}

async function capture({ dir, rake }, bidi, context) {
  const pointer = (actions) => bidi.send('input.performActions', {
    context,
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions }],
  });
  // WebDriver action sources advance in lockstep, one tick per array index, so
  // the key source pads with pauses to hold Shift across the whole drag.
  const SHIFT = '\uE008';
  const shiftPointer = (actions) => bidi.send('input.performActions', {
    context,
    actions: [
      {
        type: 'key', id: 'kbd', actions: [
          { type: 'keyDown', value: SHIFT },
          ...actions.slice(1, -1).map(() => ({ type: 'pause', duration: 0 })),
          { type: 'keyUp', value: SHIFT },
        ],
      },
      { type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions },
    ],
  });

  await bidi.send('browsingContext.navigate', {
    context, url: `http://127.0.0.1:${PORT}/prototypes/${dir}/`, wait: 'complete',
  });
  await sleep(1500); // p5 from the CDN, then setup()

  for (const [fx, fy, hold] of DROPS) {
    const [x, y] = px([fx, fy]);
    // A held pointer is never perfectly still, and some prototypes care: the
    // particle model pushes pigment away from a stationary press hard enough to
    // leave a hollow ring. Trace a small circle for the duration of the hold.
    const drift = [];
    for (let i = 1; i <= HOLD_STEPS; i++) {
      const a = (i / HOLD_STEPS) * Math.PI * 2;
      drift.push({
        type: 'pointerMove',
        x: Math.round(x + Math.cos(a) * HOLD_DRIFT_PX),
        y: Math.round(y + Math.sin(a) * HOLD_DRIFT_PX),
        duration: Math.round(hold / HOLD_STEPS),
      });
    }
    await pointer([
      { type: 'pointerMove', x, y },
      { type: 'pointerDown', button: 0 },
      ...drift,
      { type: 'pointerUp', button: 0 },
      { type: 'pause', duration: 240 },
    ]);
  }
  await settle(bidi, context);

  if (rake) {
    for (const [from, to] of RAKES) {
      const [x0, y0] = px(from), [x1, y1] = px(to);
      const steps = RAKE_STEPS;
      const path = [];
      for (let i = 1; i <= steps; i++) {
        path.push({ type: 'pointerMove', x: Math.round(x0 + (x1 - x0) * i / steps), y: Math.round(y0 + (y1 - y0) * i / steps), duration: RAKE_STEP_MS });
      }
      await shiftPointer([
        { type: 'pointerMove', x: x0, y: y0 },
        { type: 'pointerDown', button: 0 },
        ...path,
        { type: 'pointerUp', button: 0 },
      ]);
      await sleep(600);
    }
    await settle(bidi, context);
  }

  const { data } = await bidi.send('browsingContext.captureScreenshot', { context });
  const file = path.join(OUT, `${dir}.png`);
  await writeFile(file, Buffer.from(data, 'base64'));
  return file;
}

// The contact sheet is rendered in the browser from the figures we just took,
// so it can never disagree with them.
async function contactSheet(files, bidi, context) {
  const cells = await Promise.all(files.map(async (f) => {
    const b64 = (await readFile(f)).toString('base64');
    const name = path.basename(f, '.png').replace(/^marbling-/, '');
    return `<figure><img src="data:image/png;base64,${b64}"><figcaption>${name}</figcaption></figure>`;
  }));
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;background:#efe9dd;font:600 26px/1.3 ui-monospace,monospace;color:#4a4034}
    main{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;padding:18px}
    figure{margin:0}
    img{width:100%;display:block;border:1px solid #cbbfa9}
    figcaption{padding:8px 2px 0}
  </style><main>${cells.join('')}</main>`;
  memory.set('/__contact-sheet', html);
  await bidi.send('browsingContext.setViewport', { context, viewport: { width: 1600, height: 1200 }, devicePixelRatio: 1 });
  await bidi.send('browsingContext.navigate', { context, url: `http://127.0.0.1:${PORT}/__contact-sheet`, wait: 'complete' });
  await sleep(1200);
  const { data } = await bidi.send('browsingContext.captureScreenshot', { context, origin: 'document' });
  await writeFile(path.join(OUT, 'gallery.png'), Buffer.from(data, 'base64'));
  memory.delete('/__contact-sheet');
  await bidi.send('browsingContext.setViewport', { context, viewport: VIEW, devicePixelRatio: 1 });
}

async function webglAvailable(bidi, context) {
  const { result } = await bidi.send('script.evaluate', {
    target: { context }, awaitPromise: false,
    expression: `(() => { try { const c = document.createElement('canvas');
      return !!(c.getContext('webgl') || c.getContext('experimental-webgl')); } catch { return false; } })()`,
  });
  return result?.value === true;
}

async function main() {
  const filter = process.argv.slice(2);
  const wanted = filter.length
    ? PROTOTYPES.filter((p) => filter.some((f) => p.dir.includes(f)))
    : PROTOTYPES;
  if (!wanted.length) { console.error('no prototype matched', filter); process.exit(1); }

  await mkdir(OUT, { recursive: true });
  const server = await serve();
  const { proc, profile, bidi, context, browser } = await launch();
  try {
    await bidi.send('browsingContext.setViewport', { context, viewport: VIEW, devicePixelRatio: 1 });
    await bidi.send('script.addPreloadScript', { functionDeclaration: PRELOAD });
    const webgl = await webglAvailable(bidi, context);
    if (!webgl && wanted.some((p) => p.dir === 'marbling-shader-sdf')) {
      console.warn('  ! no WebGL in this browser: marbling-shader-sdf will be captured');
      console.warn('    on its 2D fallback path, not the shader path. Noted in manifest.json.');
    }

    const files = [];
    for (const p of wanted) {
      process.stdout.write(`  ${p.dir} ... `);
      files.push(await capture(p, bidi, context));
      console.log('ok');
    }
    if (!filter.length) {
      process.stdout.write('  gallery contact sheet ... ');
      await contactSheet(files, bidi, context);
      console.log('ok');
    }
    await writeFile(path.join(OUT, 'manifest.json'), JSON.stringify({
      generatedAt: new Date().toISOString().slice(0, 10),
      seed: SEED,
      viewport: VIEW,
      browser,
      webgl,
      drops: DROPS.length,
      rakePasses: RAKES.length,
      figures: files.map((x) => path.basename(x)),
      notes: webgl ? [] : ['captured without WebGL; marbling-shader-sdf shows its 2D fallback renderer'],
    }, null, 2) + '\n');
    console.log(`\n${files.length} figures -> ${path.relative(ROOT, OUT)}/ (seed ${SEED})`);
  } finally {
    proc.kill();
    server.close();
    await rm(profile, { recursive: true, force: true });
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
