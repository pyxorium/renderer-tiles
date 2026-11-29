// A browser check of Clips (called Videos until Nov 29) with the second video, One More Short Song (the Otis Taylor Band at Dazzle; claude/muxl-
// concert-live-notes.md, "The second video"), through the stand-in host: 278 pieces per track at 29.97 fps (keyframes
// forced on whole seconds, so a piece is 29 or 30 frames), 4:37, the black last 15 s; Credits with the Player row.
// Usage (in C:\thunderbird-cafe\renderer-tiles; needs Playwright with Chromium):
//   VIDEO_DIR=...\video-tracks\videos\otis-one-more-short-song node test/browser/check_video_otis.mjs [shots folder]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);
const load = (name) => { for (const p of [name, path.join(ROOT, '..', 'web-tile-foundry', 'node_modules', name), `/opt/npm-tools/node_modules/${name}`]) { try { return require(p); } catch {} } throw new Error(`${name} not found`); };
const { chromium } = load('playwright');
const SHOTS = process.argv[2] || path.join(ROOT, 'shots');
mkdirSync(SHOTS, { recursive: true });
const PORT = 5298;
const HOST = `http://127.0.0.1:${PORT}/`;
const SLOW = 'lat=300&bw=1250000';     // the owner's connection
const N = 278;

const server = spawn(process.execPath, [path.join(ROOT, 'video', 'dev', 'serve.mjs')], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok) => server.stdout.on('data', (d) => { if (String(d).includes('stand-in host')) ok(); }));

let pass = 0, fail = 0;
const check = (name, cond, detail = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${detail ? `  [${detail}]` : ''}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [];
async function open(ctx, query = '', w = 'wide') {
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${HOST}?w=${w}${query ? `&${query}` : ''}`);
  let f = null;
  for (let i = 0; i < 100 && !f; i++) { f = page.frames().find((x) => /\/tile\/index\.html/.test(x.url())); if (!f) await sleep(50); }
  const until = async (fn, ms = 8000, arg) => { const end = Date.now() + ms; while (Date.now() < end) { try { const v = await f.evaluate(fn, arg); if (v) return v; } catch {} await page.waitForTimeout(60); } return null; };
  return { page, f, until };
}
const cells = (f) => f.evaluate(() => [...document.querySelectorAll('.cell')].map((c) => c.className.replace('cell', '').trim() || '.'));
const asked = (page) => page.evaluate(() => window.__asked.map((p) => Object.keys(p)[0] + (p.piece ? `:${p.piece}` : '')));
const jumpTo = (f, t) => f.evaluate((t) => { const s = document.querySelector('.seek'); const d = globalThis.__videos?.times?.duration || 277.376; s.value = String(Math.round((t / d) * 1000)); s.dispatchEvent(new Event('input')); s.dispatchEvent(new Event('change')); }, t);
/** Presented frames while playing for `ms`: start delay, gaps over 60 and 150 ms (after the first second watched). */
async function watch(page, f, until, ms, fromT) {
  await f.evaluate(() => {
    window.__frames = [];
    const v = document.getElementById('video');
    const onFrame = (now, meta) => { window.__frames.push({ now, t: meta.mediaTime }); v.requestVideoFrameCallback(onFrame); };
    v.requestVideoFrameCallback(onFrame);
  });
  await page.waitForTimeout(ms);
  const fr = await f.evaluate(() => window.__frames);
  const gaps = [];
  for (let i = 1; i < fr.length; i++) if (fr[i].t > fromT + 1) gaps.push(fr[i].now - fr[i - 1].now);
  return { frames: fr, gaps, big: gaps.filter((g) => g > 150), mid: gaps.filter((g) => g > 60), lastT: fr.length ? fr.at(-1).t : null };
}

try {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 760 } });
  let { page, f, until } = await open(ctx);
  const record = await page.evaluate(() => fetch('/record.json').then((r) => r.json()));
  const vs = record.muxl.tracks.find((t) => t.kind === 'video').segments.map((s) => s.ref.$link);
  const as = record.muxl.tracks.find((t) => t.kind === 'audio').segments.map((s) => s.ref.$link);
  check(`the record lists ${N} video and ${N} audio pieces`, vs.length === N && as.length === N, `${vs.length}/${as.length}`);

  // ---- the record, before play ----
  check(`${N} seconds on the progress bar, none lit yet`, await until((n) => document.querySelectorAll('.cell').length === n, 8000, N) && (await cells(f)).every((c) => c === '.'));
  const line = (await f.evaluate(() => document.querySelector('.titlebox').innerText)).replace(/\s+/g, ' ');
  check('the title and the card\'s line', line === 'One More Short Song Otis Taylor Band · Dazzle, Denver, CO · June 1, 2017 · 4:37', line);
  const time0 = await f.evaluate(() => document.querySelector('.time').textContent);
  check('the time reads 0:00 / 4:37', time0 === '0:00 / 4:37', time0);
  const before = await asked(page);
  check('before play: only index.json, the two inits and the poster', before.filter((a) => a.startsWith('piece:') && (vs.includes(a.slice(6)) || as.includes(a.slice(6)))).length === 0, before.join(' '));
  await f.evaluate(() => document.querySelectorAll('.bar .ctl')[3].click());
  await until(() => !document.querySelector('.sheet').hidden);
  const sheet = (await f.evaluate(() => document.querySelector('.sheet').innerText)).replace(/\s+/g, ' ');
  check('credits: the cello solo before the violin solo', /Cello solo Beth Rosbach.*Violin solo Anne Harris/.test(sheet), sheet);
  check('credits: By, Part of, Where, When, the recorder, the credit line', /Otis Taylor Band/.test(sheet) && /Part of Dazzle, the early show/.test(sheet) && /Dazzle, Denver, CO/.test(sheet) && /June 1, 2017/.test(sheet) && /Olympus LS-20M/.test(sheet) && /Filmed by @pyxorium\.com from the audience/.test(sheet), sheet);
  const rows = await f.evaluate(() => [...document.querySelectorAll('.sheet dt')].map((d) => `${d.textContent}: ${d.nextElementSibling.textContent}`));
  check('...the last row says who plays it (the Player row)', rows.at(-1) === 'Player: Clips, a player tile chosen by the app showing this video', rows.at(-1));
  const links = await f.evaluate(() => [...document.querySelectorAll('.sheet .links button')].map((b) => b.innerText.replace(/\s+/g, ' ')));
  check('...the two links as buttons', links.join('|') === 'Otis Taylor ↗ otistaylor.com|Dazzle ↗ dazzledenver.com', links.join('|'));
  await page.screenshot({ path: path.join(SHOTS, 'otis-credits.png') });
  await page.keyboard.press('Escape');
  await page.close();

  // ---- at the owner's speed, from the start, across the first 29-frame pieces (seconds 34 and 67) ----
  const slowCtx = await browser.newContext({ viewport: { width: 1300, height: 760 } });
  ({ page, f, until } = await open(slowCtx, SLOW));
  await until((n) => document.querySelectorAll('.cell').length === n, 15000, N);
  await page.waitForTimeout(1500);
  await f.evaluate(() => { window.__pressed = performance.now(); document.querySelector('.big').click(); });
  const started = await until(() => document.getElementById('video').currentTime > 0.1 && performance.now() - window.__pressed, 15000);
  check(`at the owner's speed (300 ms a file, 1.25 MB/s): moving within 3 s of play (${Math.round(started)} ms)`, started && started < 3000, String(started));
  await f.evaluate(() => { document.getElementById('video').currentTime = 30; });
  await until(() => document.getElementById('video').currentTime > 30.5, 15000);
  const w1 = await watch(page, f, until, 42000, 30.5);
  check(`...30 s to 72 s, over the 29-frame pieces at 34 and 67: no gap over 150 ms, at most two over 60 ms (${w1.gaps.length} frames; ${w1.big.length} / ${w1.mid.length})`, w1.gaps.length > 1000 && w1.big.length === 0 && w1.mid.length <= 2, JSON.stringify(w1.mid.map(Math.round)));
  check('...the watchdog didn\'t need to nudge it', (await f.evaluate(() => globalThis.__videos.stats.nudges)) === 0);
  const lit = await cells(f);
  check('...the seconds played lit green, the ones far ahead not fetched', lit.slice(31, 70).every((c) => c === 'ok') && lit.slice(90).every((c) => c === '.'), lit.slice(28, 95).join(''));
  await page.screenshot({ path: path.join(SHOTS, 'otis-playing.png') });

  // ---- a jump to 3:41 (the card's moment) at the owner's speed ----
  await jumpTo(f, 221);
  const jumped = await until(() => { const v = document.getElementById('video'); return v.currentTime > 221.5 && !v.paused && v.currentTime; }, 15000);
  check('a jump to 3:41: playing again', !!jumped, String(jumped));
  const sec = Math.floor(await f.evaluate(() => document.getElementById('video').currentTime));
  const lit2 = await cells(f);
  check(`...the jumped-to second lit, the time reads ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`, lit2[221] === 'ok' && (await f.evaluate(() => document.querySelector('.time').textContent)).startsWith(`3:4`));
  await page.close();
  await slowCtx.close();

  // ---- Listen only, from 2:00 ----
  ({ page, f, until } = await open(ctx));
  await until((n) => document.querySelectorAll('.cell').length === n, 8000, N);
  await jumpTo(f, 120);
  await f.evaluate(() => document.querySelectorAll('.bar .ctl')[1].click());   // listen
  await until(() => document.getElementById('v').classList.contains('listen'));
  await page.evaluate(() => { window.__asked.length = 0; });
  await f.evaluate(() => document.getElementById('video').play());
  await until(() => document.getElementById('video').currentTime > 125, 15000);
  const heard = (await asked(page)).filter((a) => a.startsWith('piece:')).map((a) => a.slice(6));
  check(`Listen only from 2:00: only sound pieces asked (${heard.length})`, heard.length > 0 && heard.every((c) => as.includes(c)), heard.filter((c) => vs.includes(c)).length + ' picture pieces');
  await page.close();

  // ---- the black end: plays to "ended" with the sound on ----
  ({ page, f, until } = await open(ctx));
  await until((n) => document.querySelectorAll('.cell').length === n, 8000, N);
  await jumpTo(f, 262);
  await f.evaluate(() => document.getElementById('video').play());
  check('from 4:22 through the black 15 s: plays to the end ("ended")', await until(() => document.getElementById('video').ended, 30000));
  const end = await cells(f);
  check('...every second from 4:22 lit, the last (a third of a second) too', end.slice(263).every((c) => c === 'ok'), end.slice(258).join(''));
  check('...the time reads 4:37 / 4:37', (await f.evaluate(() => document.querySelector('.time').textContent)) === '4:37 / 4:37', await f.evaluate(() => document.querySelector('.time').textContent));
  await page.screenshot({ path: path.join(SHOTS, 'otis-end.png') });
  await page.close();

  // ---- the post slot's small layout ----
  ({ page, f, until } = await open(ctx, '', 'slot'));
  check('the small layout in a post\'s slot', await until(() => document.querySelector('.is-small'), 8000));
  await page.screenshot({ path: path.join(SHOTS, 'otis-post.png') });
  await page.close();

  check('no errors', errors.length === 0, errors.join(' | '));
} catch (e) {
  fail++;
  console.log(`FAIL (the check itself stopped) ${e.stack || e}`);
} finally {
  await browser.close();
  server.kill();
  console.log(`\n${pass} of ${pass + fail} passed`);
  process.exitCode = fail ? 1 : 0;
}
