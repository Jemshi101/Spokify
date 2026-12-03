// Renders the README demo with the built extension (run `npm run build` first):
//   docs/demo.gif     a page being read aloud: sentence and word highlights, the player's progress
//   docs/sample.m4a   the same article saved as audio, to hear the voice (a GIF has no sound)
// Uses the e2e profile so the voice model is already cached; audio is muted while recording.
// Usage: npm run demo
import puppeteer from 'puppeteer';
import http from 'node:http';
import path from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import gifenc from 'gifenc';
import { freshExtensionScripts } from '../tests/profile.mjs';

const { GIFEncoder, quantize, applyPalette } = gifenc;
const OUT = 'docs';
const W = 900;
const H = 560;
/** Frames per second in the GIF, and how long to record. */
const FPS = 8;
const SECONDS = 16;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });

const ARTICLE = `<!doctype html><html><head><meta charset="utf-8"><title>The quiet comeback of listening</title>
<style>
  body { margin: 0; font: 18px/1.6 Georgia, 'Times New Roman', serif; color: #222; background: #fbfaf7; }
  nav { font: 14px system-ui, sans-serif; padding: 14px 32px; border-bottom: 1px solid #e6e2d8; display: flex; gap: 22px; color: #555; background: #fff; }
  nav b { color: #111; margin-right: auto; }
  main { max-width: 640px; margin: 0 auto; padding: 28px 24px 300px; }
  h1 { font-size: 34px; line-height: 1.2; margin: 0 0 8px; }
  .by { font: 13px system-ui, sans-serif; color: #777; margin-bottom: 22px; }
</style></head><body>
<nav><b>The Long Read</b><span>Science</span><span>Culture</span><span>Technology</span></nav>
<main>
  <h1>The quiet comeback of listening</h1>
  <div class="by">By Maya Ortiz · 6 min read</div>
  <p>For most of history, people heard stories before they read them. Long before printed books, knowledge travelled from voice to ear.</p>
  <p>Today, listening is making a comeback. Commuters fill their mornings with audiobooks, and students play lectures at double speed.</p>
  <p>The voices have changed too. Speech models that once sounded flat and robotic now pause, breathe and stress the right words, and small versions run inside a web browser.</p>
  <p>When the voice runs on your own computer, the article you are reading never has to be sent anywhere to be spoken.</p>
</main></body></html>`;

const server = http.createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(ARTICLE)).listen(0);
const articleUrl = `http://localhost:${server.address().port}/article`;

const browser = await puppeteer.launch({
  headless: true,
  pipe: true,
  userDataDir: freshExtensionScripts(path.resolve('.e2e-profile')),
  enableExtensions: [path.resolve('dist')],
  args: ['--mute-audio', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required', '--force-color-profile=srgb'],
});

try {
  const sw = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().endsWith('sw.js'));
  const extId = new URL(sw.url()).host;
  const ext = await browser.newPage();
  await ext.goto(`chrome-extension://${extId}/popup.html`);
  const call = (msg) => ext.evaluate((m) => chrome.runtime.sendMessage({ target: 'sw', ...m }), msg);
  await ext.evaluate(() => chrome.storage.local.set({ testMute: true }));
  await ext.evaluate(() => chrome.storage.local.remove('positions'));
  await ext.evaluate(() => chrome.storage.sync.set({ settings: { systemVoice: '', engine: 'auto', voice: 'af_heart', speed: 1 } }));

  const page = await browser.newPage();
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
  await page.goto(articleUrl);
  await page.bringToFront();
  const tabId = await ext.evaluate(async (u) => (await chrome.tabs.query({ url: u }))[0]?.id, articleUrl);

  // Load the voice first, so the recording starts with speech.
  await call({ type: 'host', payload: { type: 'warmup' } });
  const until = Date.now() + 180000;
  while (!(await call({ type: 'host', payload: { type: 'env' } })).worker?.loaded && Date.now() < until) await sleep(250);
  await page.bringToFront();

  await call({ type: 'extract', mode: 'page', tabId });
  const started = Date.now() + 60000;
  while (!(await page.evaluate(() => !!CSS.highlights.get('tts-word'))) && Date.now() < started) await sleep(50);

  // Record: a screenshot per frame, each held for the time it actually took.
  const frames = [];
  const t0 = Date.now();
  let last = t0;
  while (Date.now() - t0 < SECONDS * 1000) {
    const png = await page.screenshot({ type: 'png' });
    const now = Date.now();
    frames.push({ png, ms: now - last });
    last = now;
    const wait = 1000 / FPS - (Date.now() - now);
    if (wait > 0) await sleep(wait);
  }
  await call({ type: 'host', payload: { type: 'stop' } });

  const gif = GIFEncoder();
  for (const [i, f] of frames.entries()) {
    const { data, width, height } = PNG.sync.read(f.png);
    const palette = quantize(data, 256);
    gif.writeFrame(applyPalette(data, palette), width, height, { palette, delay: i + 1 < frames.length ? frames[i + 1].ms : 1500 });
  }
  gif.finish();
  writeFileSync(`${OUT}/demo.gif`, gif.bytes());
  console.log(`${OUT}/demo.gif · ${frames.length} frames · ${(gif.bytes().length / 1e6).toFixed(1)} MB`);

  // The voice itself: save the article as audio and copy the file out of the extension's library.
  await call({ type: 'saveAudio', mode: 'page', tabId });
  let dialog;
  const dEnd = Date.now() + 15000;
  while (!(dialog = page.frames().find((f) => f.url().includes('/audio-panel.html'))) && Date.now() < dEnd) await sleep(100);
  await dialog.waitForFunction(() => !document.getElementById('download').hidden, { timeout: 180000 });
  const b64 = await ext.evaluate(async () => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('spokify-audio', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const files = await new Promise((res) => { const r = db.transaction('files').objectStore('files').getAll(); r.onsuccess = () => res(r.result); });
    const file = files.sort((a, b) => b.created - a.created)[0];
    const bytes = new Uint8Array(await file.blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  });
  writeFileSync(`${OUT}/sample.m4a`, Buffer.from(b64, 'base64'));
  console.log(`${OUT}/sample.m4a`);
} finally {
  await browser.close();
  server.close();
}
