#!/usr/bin/env node
// Regenerate the figures in README.md.
//
// Drives a headless browser over WebDriver BiDi, loads tools/capture.html once
// per figure, and screenshots the result. No npm dependencies: Node ships a
// WebSocket client and Firefox ships the BiDi endpoint.
//
//   node tools/figures.mjs           # every figure, plus the contact sheet
//   node tools/figures.mjs grains    # just the ones whose name matches
//
// Env: BROWSER=/path/to/firefox  OUT=docs/images  PORT=8123
//
// The gesture script itself lives in tools/figure-script.js and runs on the
// engine's fixed-timestep path, so these images are reproducible rather than
// merely repeatable — see docs/images/README.md.

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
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
/** Figures are captured at full size and stored smaller; see capture.html. */
const FIGURE_SCALE = Number(process.env.FIGURE_SCALE || 0.72);

/** Every figure the README uses, and the capture-page query that makes it. */
const FIGURES = [
  { name: 'stone', query: { script: 'stone' }, caption: 'battal (stone)' },
  { name: 'gelgit', query: { script: 'gelgit' }, caption: 'gel-git' },
  { name: 'nonpareil', query: { script: 'nonpareil' }, caption: 'nonpareil' },
  { name: 'feather', query: { script: 'feather' }, caption: 'feather' },
  { name: 'curl', query: { script: 'curl' }, caption: 'french curl' },
  { name: 'gestures', query: { script: 'gestures' }, caption: 'drops and one comb stroke' },
  { name: 'texture-off', query: { script: 'nonpareil', texture: '0' }, caption: 'flat fills' },
  { name: 'texture-on', query: { script: 'nonpareil' }, caption: 'with the texture pass' },
  { name: 'palette-bright', query: { script: 'feather', palette: '1' }, caption: 'bright playful' },
  { name: 'palette-subdued', query: { script: 'feather', palette: '2' }, caption: 'subdued' },
  { name: 'palette-ink', query: { script: 'feather', palette: '3' }, caption: 'monochrome ink' },

  { name: 'stripes', query: { script: 'stripes' }, caption: 'poured stripes' },
  { name: 'shal', query: { script: 'shal' }, caption: 'şal (shawl)' },
  { name: 'olddutch', query: { script: 'olddutch' }, caption: 'old Dutch' },
  { name: 'waved', query: { script: 'waved' }, caption: 'waved nonpareil' },
  { name: 'chevron', query: { script: 'chevron' }, caption: 'chevron' },
  { name: 'bouquet', query: { script: 'bouquet' }, caption: 'bouquet' },
  { name: 'birdwing', query: { script: 'birdwing' }, caption: 'bird wing' },
  { name: 'hatip', query: { script: 'hatip' }, caption: 'hatip (drawn flowers)' },
  { name: 'suminagashi', query: { script: 'suminagashi' }, caption: 'suminagashi' },
  { name: 'spanish', query: { script: 'spanish' }, caption: 'Spanish ripple' },
  { name: 'italianvein', query: { script: 'italianvein' }, caption: 'Italian hair vein' },
  { name: 'antiquespot', query: { script: 'antiquespot' }, caption: 'antique spot' },

  { name: 'rake-comb', query: { script: 'rake-comb' }, caption: 'straight teeth' },
  { name: 'rake-wavy', query: { script: 'rake-wavy' }, caption: 'wavy: a rolled comb' },
  { name: 'rake-chevron', query: { script: 'rake-chevron' }, caption: 'chevron: a swung comb' },
  { name: 'rake-arc', query: { script: 'rake-arc' }, caption: 'arc: a curved rake' },
];

/**
 * Figures written to disk. These dense patterns compress badly, so anything that
 * only exists to be tiled into a contact sheet is captured, used, and dropped
 * rather than stored twice.
 */
const KEEP = new Set(['stone', 'gestures', 'sequence', 'texture', 'palettes']);

/** The traditional sequence: each pattern is the one before it, plus a tool. */
const SEQUENCE = ['stone', 'gelgit', 'nonpareil', 'feather'];
/** What the per-pixel texture pass contributes, side by side. */
const TEXTURE_SHEET = ['texture-off', 'texture-on'];
/** The palette strip. */
const PALETTE_SHEET = ['feather', 'palette-bright', 'palette-subdued', 'palette-ink'];
/** The rest of the traditional canon, past the four the sequence walks. */
const TECHNIQUES_SHEET = [
  'stripes', 'shal', 'olddutch', 'waved',
  'chevron', 'bouquet', 'birdwing', 'hatip',
  'suminagashi', 'spanish', 'italianvein', 'antiquespot',
];
/** One ground, one direction, four tools — so the tooth is the only variable. */
const RAKES_SHEET = ['rake-comb', 'rake-wavy', 'rake-chevron', 'rake-arc'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- static file server over the repo -------------------------------------
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
};
const memory = new Map();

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
    if (!file.startsWith(ROOT) || !existsSync(file)) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(await readFile(file));
  });
  return new Promise((ok) => server.listen(PORT, '127.0.0.1', () => ok(server)));
}

// --- WebDriver BiDi client -------------------------------------------------
class Bidi {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.onmessage = (e) => this.#recv(e.data);
  }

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
  const proc = spawn(
    BROWSER,
    [
      '--headless', '--no-remote', '--profile', profile,
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--window-size=${VIEW.width},${VIEW.height}`, 'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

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
  await new Promise((ok, no) => {
    ws.onopen = ok;
    ws.onerror = () => no(new Error('BiDi websocket refused'));
  });
  const bidi = new Bidi(ws);
  const session = await bidi.send('session.new', { capabilities: { alwaysMatch: { webSocketUrl: true } } });
  const { browserName, browserVersion } = session.capabilities;
  const { contexts } = await bidi.send('browsingContext.getTree', {});
  return { proc, profile, bidi, context: contexts[0].context, browser: `${browserName} ${browserVersion}` };
}

async function evaluate(bidi, context, expression) {
  const res = await bidi.send('script.evaluate', {
    target: { context },
    awaitPromise: false,
    expression,
  });
  return res.result?.value;
}

async function capture(figure, bidi, context) {
  const query = new URLSearchParams({
    seed: String(SEED),
    w: String(VIEW.width),
    h: String(VIEW.height),
    ...figure.query,
  });
  await bidi.send('browsingContext.navigate', {
    context,
    url: `http://127.0.0.1:${PORT}/tools/capture.html?${query}`,
    wait: 'complete',
  });

  // The page paints synchronously and then sets a flag; there is no animation
  // to wait out, only module loading.
  for (let i = 0; i < 200; i++) {
    const err = await evaluate(bidi, context, 'window.__figureError || null');
    if (err) throw new Error(`${figure.name}: ${err}`);
    if (await evaluate(bidi, context, 'window.__figureReady === true')) break;
    await sleep(100);
  }
  if (!(await evaluate(bidi, context, 'window.__figureReady === true'))) {
    throw new Error(`${figure.name}: capture page never became ready`);
  }

  const stats = await evaluate(bidi, context, 'JSON.stringify(window.__figureStats || {})');
  const dataUrl = await evaluate(bidi, context, `window.__figurePng(${FIGURE_SCALE})`);
  const png = dataUrl.split(',')[1];
  const kept = KEEP.has(figure.name);
  if (kept) await writeFile(path.join(OUT, `${figure.name}.png`), Buffer.from(png, 'base64'));
  return { name: figure.name, png, kept, stats: JSON.parse(stats || '{}') };
}

/**
 * Contact sheets are rendered in the browser from the figures just captured, so
 * they can never disagree with them.
 */
async function contactSheet(bidi, context, names, outName, columns, captured, rowHeight = 420) {
  const cells = names.map((name) => {
    const fig = FIGURES.find((f) => f.name === name);
    const b64 = captured.get(name);
    if (!b64) throw new Error(`${outName} needs ${name}, which was not captured`);
    return `<figure><img src="data:image/png;base64,${b64}"><figcaption>${fig.caption}</figcaption></figure>`;
  });
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;background:#efe9dd;font:600 19px/1.3 ui-monospace,monospace;color:#4a4034}
    main{display:grid;grid-template-columns:repeat(${columns},1fr);gap:14px;padding:14px}
    figure{margin:0}
    img{width:100%;display:block;border:1px solid #cbbfa9}
    figcaption{padding:6px 2px 0}
  </style><main>${cells.join('')}</main>`;

  memory.set('/__sheet', html);
  const rows = Math.ceil(names.length / columns);
  await bidi.send('browsingContext.setViewport', {
    context,
    // The floor is there so a one-row sheet is not a sliver, but it has to
    // give way to a short row or a wide sheet ends up mostly background.
    viewport: { width: 1200, height: Math.max(Math.min(320, rowHeight), rows * rowHeight) },
    devicePixelRatio: 1,
  });
  await bidi.send('browsingContext.navigate', {
    context, url: `http://127.0.0.1:${PORT}/__sheet`, wait: 'complete',
  });
  await sleep(900);
  const { data } = await bidi.send('browsingContext.captureScreenshot', { context, origin: 'document' });
  await writeFile(path.join(OUT, `${outName}.png`), Buffer.from(data, 'base64'));
  memory.delete('/__sheet');
  await bidi.send('browsingContext.setViewport', { context, viewport: VIEW, devicePixelRatio: 1 });
}

async function main() {
  const filter = process.argv.slice(2);
  const wanted = filter.length ? FIGURES.filter((f) => filter.some((x) => f.name.includes(x))) : FIGURES;
  if (!wanted.length) {
    console.error('no figure matched', filter);
    process.exit(1);
  }

  await mkdir(OUT, { recursive: true });
  const server = await serve();
  const { proc, profile, bidi, context, browser } = await launch();
  try {
    await bidi.send('browsingContext.setViewport', { context, viewport: VIEW, devicePixelRatio: 1 });

    const captured = new Map();
    const stats = {};
    const files = [];
    for (const figure of wanted) {
      process.stdout.write(`  ${figure.name.padEnd(16)} `);
      const result = await capture(figure, bidi, context);
      captured.set(result.name, result.png);
      stats[figure.name] = result.stats;
      if (result.kept) files.push(`${result.name}.png`);
      const s = result.stats;
      console.log(
        `${s.drops} drops · ${s.vertices} verts · ${s.buildMs}ms build · ${s.renderMs}ms render` +
          (result.kept ? '' : ' · sheet only'),
      );
    }

    if (!filter.length) {
      process.stdout.write('  sequence sheet ... ');
      await contactSheet(bidi, context, SEQUENCE, 'sequence', 2, captured);
      console.log('ok');
      process.stdout.write('  texture sheet ... ');
      await contactSheet(bidi, context, TEXTURE_SHEET, 'texture', 2, captured);
      console.log('ok');
      process.stdout.write('  palettes sheet ... ');
      await contactSheet(bidi, context, PALETTE_SHEET, 'palettes', 2, captured);
      console.log('ok');
      process.stdout.write('  rakes sheet ... ');
      await contactSheet(bidi, context, RAKES_SHEET, 'rakes', 4, captured, 232);
      console.log('ok');
      process.stdout.write('  techniques sheet ... ');
      await contactSheet(bidi, context, TECHNIQUES_SHEET, 'techniques', 4, captured, 224);
      console.log('ok');

      await writeFile(
        path.join(OUT, 'manifest.json'),
        `${JSON.stringify(
          {
            generatedAt: new Date().toISOString().slice(0, 10),
            seed: SEED,
            viewport: VIEW,
            browser,
            figures: files,
            stats,
          },
          null,
          2,
        )}\n`,
      );
    }
    console.log(`\n${files.length} figures -> ${path.relative(ROOT, OUT)}/ (seed ${SEED})`);
  } finally {
    proc.kill();
    server.close();
    await rm(profile, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
