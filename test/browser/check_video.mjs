// A browser check of the video renderer, "Clips" (called Videos until Nov 29; video\tile\, claude/muxl-concert-plan.md), through its stand-in
// host (video\dev\serve.mjs: the tile in a frame, answering "ready" with the concert's record and every { piece } and
// { picture } request from the real MUXL media, as Raku does): the card's lines and the seconds, nothing but index.json,
// the inits and the poster before play; on play the second watched and the next two asked for together; every piece
// checked (a changed one refused and marked, a missing one asked for again later); frame by frame at the owner's speed
// (300 ms a file, 1.25 MB/s shared); a jump; Listen only (audio pieces only, the poster in the picture's place, the
// time kept) and back; the five looks, remembered; the credits and a link asked of the host; to the end; not a video,
// another format, opened alone (the banner and two videos to try, on a computer and a phone); the post slot's small layout with the top right left clear;
// signatures (S2PA): none from a host that doesn't check, blue marks and the Credits box, seconds 12 and 40 not signed and still playing, a key not listed then, an unreadable history; the host's own name in the box and a refusal (RH13); no errors.
// Run in the build chat: node test/browser/check_video.mjs [folder for screenshots]   (needs Playwright, and the media:
// VIDEO_DIR, default C:\thunderbird-cafe\video-tracks\videos\waxahatchee-fruits, made there with npm run media)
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
const PORT = 5297;
const HOST = `http://127.0.0.1:${PORT}/`;
const SLOW = 'lat=300&bw=1250000';     // the owner's connection (claude/video-tile-lessons.md)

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
  const frame = async () => { for (let i = 0; i < 100; i++) { const f = page.frames().find((x) => /\/tile\/index\.html/.test(x.url())); if (f) return f; await sleep(50); } return null; };
  const f = await frame();
  // presented frames, in the tile (requestVideoFrameCallback), for the frame-by-frame check
  const until = async (fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { try { const v = await f.evaluate(fn); if (v) return v; } catch {} await page.waitForTimeout(60); } return null; };
  return { page, f, until };
}
const cells = (f) => f.evaluate(() => [...document.querySelectorAll('.cell')].map((c) => c.className.replace('cell', '').trim() || '.'));
const asked = (page) => page.evaluate(() => window.__asked.map((p) => Object.keys(p)[0] + (p.piece ? `:${p.piece}` : '')));
const click = (f, sel) => f.evaluate((s) => document.querySelector(s).click(), sel);
const ctl = (f, i) => f.evaluate((i) => document.querySelectorAll('.bar .ctl')[i].click(), i);   // 0 play, 1 listen, 2 mute, 3 credits, 4 gear

try {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 760 } });
  let { page, f, until } = await open(ctx);
  const record = await page.evaluate(() => fetch('/record.json').then((r) => r.json()));
  const vs = record.muxl.tracks.find((t) => t.kind === 'video').segments.map((s) => s.ref.$link);
  const as = record.muxl.tracks.find((t) => t.kind === 'audio').segments.map((s) => s.ref.$link);
  const second = (cid) => { const i = vs.indexOf(cid); return i >= 0 ? i : as.indexOf(cid); };

  // ---- the record, before play ----
  check('the record is shown', await until(() => document.getElementById('v').dataset.state === 'video'));
  check('the title and the card\'s line', (await f.evaluate(() => document.querySelector('.titlebox').innerText)).replace(/\s+/g, ' ') === 'Fruits of My Labor Waxahatchee · Red Rocks Amphitheatre, Morrison, CO · May 3, 2022 · 1:20');
  check('80 seconds on the progress bar, none lit yet', await until(() => document.querySelectorAll('.cell').length === 80) && (await cells(f)).every((c) => c === '.'));
  check('the poster, from the host\'s picture request', await until(() => document.querySelector('.poster').src.startsWith('blob:') && document.querySelector('.poster').naturalWidth === 960));
  await page.waitForTimeout(600);
  const before = await asked(page);
  const pieces = before.filter((a) => a.startsWith('piece:')).map((a) => a.slice(6));
  check('before play: only index.json and both inits asked for (no seconds)', pieces.length === 3 && pieces.includes(record.muxl.index.ref.$link) && record.muxl.tracks.every((t) => pieces.includes(t.init.ref.$link)), JSON.stringify(before));
  check('...asked for at once, with the poster', before.length === 4 && before.includes('picture'));
  const mbOf = (tracks) => (tracks.reduce((n, t) => n + t.init.size + t.segments.reduce((m, x) => m + x.size, 0), 0) / 1048576).toFixed(1);
  const sizeWords = `${mbOf(record.muxl.tracks)} MB to watch · ${mbOf(record.muxl.tracks.filter((t) => t.kind === 'audio'))} MB to listen · fetched a second at a time`;
  check(`the size line: what it would take to watch, and to listen ("${sizeWords}")`, (await f.evaluate(() => document.querySelector('.note').textContent)) === sizeWords);
  check('the time reads 0:00 / 1:20', (await f.evaluate(() => document.querySelector('.time').textContent)) === '0:00 / 1:20');
  await page.locator('#f').screenshot({ path: path.join(SHOTS, 'video-before.png') });

  // ---- play (fast host) ----
  await click(f, '.big');
  check('it plays', await until(() => document.getElementById('video').currentTime > 1.5));
  const tl = await page.evaluate(() => window.__timeline);
  const seg = tl.filter((x) => vs.includes(x.cid) || as.includes(x.cid));
  const firstSix = seg.slice(0, 6);
  check('on play: seconds 1 to 3 (picture and sound) asked for together', firstSix.length === 6 && firstSix.every((x) => second(x.cid) <= 2) && (firstSix.at(-1).asked - firstSix[0].asked) < 100, JSON.stringify(firstSix.map((x) => [second(x.cid), x.asked])));
  check('the seconds light up as their pieces are checked', await until(() => [...document.querySelectorAll('.cell')].slice(0, 2).every((c) => c.classList.contains('ok'))));
  check('...and only the ones fetched', (await cells(f)).slice(10).every((c) => c === '.'));
  check('the tile asks only for pieces of this record', (await page.evaluate(() => window.__asked.every((p) => p.from && p.from.startsWith('at://did:plc:rqbqpaaluty5v47jwciowpik/cafe.thunderbird.video.track/')))));
  check('the controls fade while it plays', await until(() => document.getElementById('v').classList.contains('idle'), 5000));
  await page.mouse.move(400, 300); await page.mouse.move(420, 320);
  check('...and come back with the mouse', await until(() => !document.getElementById('v').classList.contains('idle'), 2000));

  // ---- a jump ----
  await f.evaluate(() => { const s = document.querySelector('.seek'); s.value = '500'; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); });
  check('a jump to the middle plays from there', await until(() => { const v = document.getElementById('video'); return v.currentTime > 41 && !v.paused; }));
  const afterJump = (await page.evaluate(() => window.__timeline)).filter((x) => vs.includes(x.cid) || as.includes(x.cid)).map((x) => second(x.cid));
  check('...fetching the second jumped to and the two after it, not the ones skipped', [40, 41, 42].every((g) => afterJump.includes(g)) && !afterJump.includes(20), JSON.stringify(afterJump));
  check('the knob follows', parseFloat(await f.evaluate(() => document.getElementById('v').style.getPropertyValue('--p'))) > 50);

  // ---- Listen only ----
  const tBefore = await f.evaluate(() => document.getElementById('video').currentTime);
  const nBefore = (await page.evaluate(() => window.__timeline.length));
  await ctl(f, 1);
  check('Listen only: pressed, the poster in the picture\'s place, the note says so', await until(() => document.getElementById('v').classList.contains('listen') && getComputedStyle(document.querySelector('.poster')).display !== 'none' && document.querySelectorAll('.bar .ctl')[1].getAttribute('aria-pressed') === 'true'));
  check('...it keeps playing from where it was', await until(() => { const v = document.getElementById('video'); return !v.paused && v.currentTime > 0; }) && Math.abs((await f.evaluate(() => document.getElementById('video').currentTime)) - tBefore) < 3);
  await page.waitForTimeout(2500);
  const listenAsked = (await page.evaluate(() => window.__timeline)).slice(nBefore).map((x) => x.cid);
  const inits = record.muxl.tracks.map((t) => t.init.ref.$link);
  check('...and asks only for sound pieces (and the sound\'s init)', listenAsked.length > 0 && listenAsked.every((c) => as.includes(c) || c === inits[1]) && !listenAsked.some((c) => vs.includes(c)), JSON.stringify(listenAsked.map((c) => [vs.includes(c) ? 'v' : as.includes(c) ? 'a' : 'i', second(c)])));
  check('...four seconds ahead', listenAsked.filter((c) => as.includes(c)).length >= 5);
  check('...those seconds lit dimmer (sound only)', (await cells(f)).some((c) => c === 'aud'));
  await page.locator('#f').screenshot({ path: path.join(SHOTS, 'video-listen.png') });
  await ctl(f, 1);
  check('back to the picture: plays on, picture pieces asked again', await until(() => !document.getElementById('v').classList.contains('listen') && !document.getElementById('video').paused && document.getElementById('video').videoWidth === 1280));

  // ---- looks ----
  await ctl(f, 4);
  check('the gear opens the look menu with the five looks', await until(() => !document.querySelector('.lookmenu').hidden) && (await f.evaluate(() => document.querySelectorAll('.lookmenu button').length)) === 5);
  check('...the swatches show the poster', await f.evaluate(() => document.querySelector('.lookmenu .sw').style.backgroundImage.includes('blob:')));
  await f.evaluate(() => document.querySelector('.lookmenu [data-look="noir"]').click());
  check('Noir applied, the menu closed', await until(() => document.getElementById('v').classList.contains('look-noir') && document.querySelector('.lookmenu').hidden));
  check('...the filter is on the video', /grayscale/.test(await f.evaluate(() => getComputedStyle(document.getElementById('video')).filter)));
  await page.locator('#f').screenshot({ path: path.join(SHOTS, 'video-noir.png') });

  // ---- credits and a link ----
  await f.evaluate(() => document.getElementById('video').pause());
  await ctl(f, 3);
  check('Credits open over the video', await until(() => !document.querySelector('.sheet').hidden));
  const sheet = (await f.evaluate(() => document.querySelector('.sheet').innerText)).replace(/\s+/g, ' ');
  check('...the credits, names only, worded for any event (By, Part of) and the credit line', ['By Waxahatchee', 'Written by Lucinda Williams', 'Opening for Jason Isbell and the 400 Unit', 'When May 3, 2022', 'Part of Saint Cloud tour', 'Credit Filmed by @pyxorium.com from the audience', 'Shared by @pyxorium.com'].every((s) => sheet.includes(s)), sheet);
  const rows = await f.evaluate(() => [...document.querySelectorAll('.sheet dt')].map((d) => `${d.textContent}: ${d.nextElementSibling.textContent}`));
  check('...the last row says who plays it (the Player row)', rows.at(-1) === 'Player: Clips, a player tile chosen by the app showing this video', rows.join(' | '));
  check('...the two links, as buttons with their sites', (await f.evaluate(() => [...document.querySelectorAll('.sheet .links button')].map((b) => b.innerText.replace(/\s+/g, ' ')))).join('|') === 'Waxahatchee ↗ waxahatchee.com|Red Rocks Amphitheatre ↗ redrocksonline.com');
  await page.locator('#f').screenshot({ path: path.join(SHOTS, 'video-credits.png') });
  await f.evaluate(() => document.querySelectorAll('.sheet .links button')[1].click());
  check('a link is asked of the host (which asks the viewer first)', await page.evaluate(() => window.__links.join()) === 'https://www.redrocksonline.com/');
  check('...no link the tile opens itself', (await f.evaluate(() => document.querySelectorAll('.sheet a[href]').length)) === 0);
  await page.keyboard.press('Escape');
  check('Esc closes the credits', await until(() => document.querySelector('.sheet').hidden));

  // ---- to the end ----
  await f.evaluate(() => { const v = document.getElementById('video'); v.currentTime = 76.5; v.play(); });
  check('it plays to the end ("ended")', await until(() => document.getElementById('video').ended, 12000));
  check('...the last second lit', (await cells(f)).at(-1) === 'ok');

  // ---- the look remembered ----
  await page.close();
  ({ page, f, until } = await open(ctx));
  check('the look is remembered (the tile\'s own storage, here)', await until(() => document.getElementById('v').classList.contains('look-noir')));
  await f.evaluate(() => localStorage.removeItem('videos.look'));
  await page.close();

  // ---- frame by frame at the owner's speed, in a fresh context ----
  const slowCtx = await browser.newContext({ viewport: { width: 1300, height: 760 } });
  ({ page, f, until } = await open(slowCtx, SLOW));
  await until(() => document.querySelectorAll('.cell').length === 80, 15000);
  await page.waitForTimeout(1500);   // index.json and the inits in
  await f.evaluate(() => {
    window.__frames = [];
    const v = document.getElementById('video');
    const onFrame = (now, meta) => { window.__frames.push({ now, t: meta.mediaTime }); v.requestVideoFrameCallback(onFrame); };
    v.requestVideoFrameCallback(onFrame);
    window.__pressed = performance.now();
    document.querySelector('.big').click();
  });
  await until(() => document.getElementById('video').currentTime > 15, 30000);
  const fr = await f.evaluate(() => ({ frames: window.__frames, pressed: window.__pressed }));
  const firstFrame = fr.frames.find((x) => x.t > 0.1);
  const startMs = firstFrame ? Math.round(firstFrame.now - fr.pressed) : null;
  const gaps = [];
  for (let i = 1; i < fr.frames.length; i++) if (fr.frames[i].t > 1) gaps.push(fr.frames[i].now - fr.frames[i - 1].now);
  const big = gaps.filter((g) => g > 150), mid = gaps.filter((g) => g > 60);
  check(`at the owner's speed: moving within 3 s of pressing play (${startMs} ms; three seconds of 440 KB pieces)`, startMs !== null && startMs < 3000, String(startMs));
  check(`...after the first second, no presented-frame gap over 150 ms, at most two over 60 ms (${gaps.length} frames; ${big.length} over 150, ${mid.length} over 60)`, gaps.length > 300 && big.length === 0 && mid.length <= 2, JSON.stringify(mid.map((g) => Math.round(g))));
  check('...the watchdog didn\'t need to nudge it', (await f.evaluate(() => globalThis.__videos.stats.nudges)) === 0);
  await page.close();
  await slowCtx.close();

  // ---- a changed piece, a missing one ----
  ({ page, f, until } = await open(ctx, 's=concert&a=bad5'));
  await until(() => document.querySelectorAll('.cell').length === 80);
  await click(f, '.big');
  await until(() => document.getElementById('video').currentTime > 0.3);
  await f.evaluate(() => { const v = document.getElementById('video'); v.currentTime = 5.2; });
  check('a piece that doesn\'t match its address: its second marked, the note says so', await until(() => document.querySelectorAll('.cell')[5].classList.contains('bad') && /didn't match its address/.test(document.querySelector('.note').textContent)), JSON.stringify(await cells(f)));
  check('...and it isn\'t played', await until(() => { const v = document.getElementById('video'); const r = v.buffered; for (let i = 0; i < r.length; i++) if (r.start(i) <= 5.5 && 5.5 < r.end(i)) return false; return true; }));
  await page.close();
  ({ page, f, until } = await open(ctx, 's=concert&a=lost5'));
  await until(() => document.querySelectorAll('.cell').length === 80);
  await click(f, '.big');
  await until(() => document.getElementById('video').currentTime > 0.3);
  await f.evaluate(() => { document.getElementById('video').currentTime = 5.2; });
  check('a piece the host couldn\'t fetch: the note says it\'s asked for again', await until(() => /couldn't fetch the video[^]*asked for again/.test(document.querySelector('.note').textContent)));
  check('...its second not marked as wrong', !(await f.evaluate(() => document.querySelectorAll('.cell')[5].classList.contains('bad'))));
  await page.waitForTimeout(2500);
  const again = (await page.evaluate(() => window.__timeline)).filter((x) => x.cid === vs[5]).length;
  check('...and asked for again as the video stays on it', again >= 2, String(again));
  await page.close();

  // ---- signatures (S2PA, claude/s2pa-video-plan.md S8 to S11, S23): the stand-in answers { pieceSigned } as Raku does ----
  const N = vs.length;
  const sigs = (f) => f.evaluate(() => [...document.querySelectorAll('.sig')].map((c) => c.className.replace('sig', '').trim() || '.'));
  ({ page, f, until } = await open(ctx, 's=concert&g=none'));
  await until(() => document.querySelectorAll('.cell').length > 0);
  await click(f, '.big');
  await until(() => document.querySelectorAll('.cell.ok').length >= 3);
  await page.waitForTimeout(400);
  check('signatures: a host that doesn\'t check (Raku until now): no marks, nothing in Credits', await f.evaluate(() => document.querySelector('.sigs').hidden && window.__videos.marks === null && document.querySelector('.sheet .signed').hidden));
  await page.close();
  ({ page, f, until } = await open(ctx, 's=concert&g=all'));
  await until(() => document.querySelectorAll('.cell').length > 0);
  await click(f, '.big');
  check('signatures: all signed: a blue line under each second as its pieces come in', await until(() => !document.querySelector('.sigs').hidden && [...document.querySelectorAll('.sig')].slice(0, 3).every((c) => c.classList.contains('yes'))), JSON.stringify(await sigs(f)));
  check('...only under seconds that came in', (await sigs(f)).every((m, g) => m === '.' || (g < N && m === 'yes')) && (await sigs(f)).slice(-5).every((m) => m === '.'));
  await ctl(f, 3);
  const box = await f.evaluate(() => { const b = document.querySelector('.sheet .signed'); return { hidden: b.hidden, cls: b.className, text: b.innerText.replace(/\s+/g, ' ') }; });
  check('...Credits: "Signed by thunderbirdwine.bsky.social: N of M seconds checked so far" at the top', !box.hidden && box.cls === 'signed' && new RegExp(`^✓ Signed by thunderbirdwine\\.bsky\\.social: \\d+ of ${N} seconds checked so far`).test(box.text), box.text);
  check('...and what it shows: the key listed as #s2pa when the video was published', /listed in its DID document \(as #s2pa\) when this video was published/.test(box.text));
  check('...the box above the credits list', await f.evaluate(() => { const b = document.querySelector('.sheet .signed'), d = document.querySelector('.sheet dl'); return b.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING; }));
  await page.locator('#f').screenshot({ path: path.join(SHOTS, 'video-signed-credits.png') });
  await ctl(f, 3);
  await ctl(f, 1);   // Listen only: the sound pieces alone carry the mark
  await until(() => document.getElementById('v').classList.contains('listen') && window.__videos.mode === 'listen');
  await page.waitForTimeout(800);
  await f.evaluate((t) => { document.getElementById('video').currentTime = t; }, Math.min(30.2, N - 3));
  check('...Listen only: the sound piece alone marks its second', await until(() => { const s = document.querySelectorAll('.sig'); return document.getElementById('v').classList.contains('listen') && s[Math.min(30, s.length - 3)].classList.contains('yes'); }, 10000));
  check('...without a host name: "checked by the page showing this video"', /checked by the page showing this video as it arrives/.test(box.text), box.text);
  await page.close();
  // The page names itself (claude/renderer-host-module-plan.md, RH13, RH14): the blog sends "thunderbird.cafe"
  ({ page, f, until } = await open(ctx, 's=concert&g=all&n=thunderbird.cafe'));
  await until(() => document.querySelectorAll('.cell').length > 0);
  await click(f, '.big');
  await until(() => [...document.querySelectorAll('.sig')].slice(0, 2).every((c) => c.classList.contains('yes')));
  await ctl(f, 3);
  const boxN = await f.evaluate(() => document.querySelector('.sheet .signed').innerText.replace(/\s+/g, ' '));
  check('signatures: a host that names itself: "checked by thunderbird.cafe as it arrives"', /checked by thunderbird\.cafe as it arrives/.test(boxN), boxN);
  await page.locator('#f').screenshot({ path: path.join(SHOTS, 'video-signed-named-host.png') });
  await page.close();
  ({ page, f, until } = await open(ctx, 's=concert&a=lost5&n=thunderbird.cafe'));
  await until(() => document.querySelectorAll('.cell').length > 0);
  await click(f, '.big');
  await until(() => document.getElementById('video').currentTime > 0.3);
  await f.evaluate(() => { document.getElementById('video').currentTime = 5.2; });
  const lostText = await until(() => /thunderbird\.cafe couldn't fetch the video from its account's server\./.test(document.querySelector('.note').textContent));
  check('...and in a refusal: "thunderbird.cafe couldn\'t fetch the video from its account\'s server."', Boolean(lostText));
  await page.close();
  ({ page, f, until } = await open(ctx, 's=concert&g=some'));
  await until(() => document.querySelectorAll('.cell').length > 0);
  await click(f, '.big');
  await until(() => document.getElementById('video').currentTime > 0.3);
  await f.evaluate(() => { document.getElementById('video').currentTime = 11.2; });
  check('signatures: second 12 not signed: its mark pink-red', await until(() => document.querySelectorAll('.sig')[11].classList.contains('no')), JSON.stringify((await sigs(f)).slice(8, 16)));
  check('...the seconds after it blue (second 11, skipped by the jump, has no mark yet)', await until(() => document.querySelectorAll('.sig')[12].classList.contains('yes') && document.querySelectorAll('.sig')[13].classList.contains('yes')) && (await sigs(f))[10] === '.');
  check('...and it still plays, through second 12 (S9)', await until(() => document.getElementById('video').currentTime > 12.6, 10000) && !(await f.evaluate(() => document.querySelectorAll('.cell')[11].classList.contains('bad'))));
  await f.evaluate(() => { document.getElementById('video').currentTime = 39.2; });
  check('...second 40 (a broken signature) pink-red too', await until(() => document.querySelectorAll('.sig')[39].classList.contains('no')));
  await ctl(f, 3);
  const box2 = await f.evaluate(() => { const b = document.querySelector('.sheet .signed'); return { cls: b.className, text: b.innerText.replace(/\s+/g, ' ') }; });
  check('...Credits names them, in pink-red: "seconds 12 and 40 not signed", and that they still play', box2.cls === 'signed some' && /seconds checked so far; seconds 12 and 40 not signed/.test(box2.text) && /still plays/.test(box2.text), box2.text);
  await page.locator('#f').screenshot({ path: path.join(SHOTS, 'video-signed-some.png') });
  await ctl(f, 3);
  await page.locator('#f').screenshot({ path: path.join(SHOTS, 'video-signed-some-bar.png') });
  await page.close();
  ({ page, f, until } = await open(ctx, 's=concert&g=unlisted'));
  await until(() => document.querySelectorAll('.cell').length > 0);
  await click(f, '.big');
  check('signatures: a key not listed when the video was published: the marks show, pink-red', await until(() => !document.querySelector('.sigs').hidden && [...document.querySelectorAll('.sig')].slice(0, 3).every((c) => c.classList.contains('no'))));
  await ctl(f, 3);
  const box3 = await f.evaluate(() => { const b = document.querySelector('.sheet .signed'); return { cls: b.className, text: b.innerText.replace(/\s+/g, ' ') }; });
  check('...Credits: "Signatures that don\'t check", no ✓', box3.cls === 'signed some' && /^Signatures that don’t check: none of \d+ seconds checked so far; seconds 1, 2/.test(box3.text) && !box3.text.includes('✓'), box3.text);
  await page.close();
  ({ page, f, until } = await open(ctx, 's=concert&g=unread'));
  await until(() => document.querySelectorAll('.cell').length > 0);
  await click(f, '.big');
  await until(() => document.querySelectorAll('.cell.ok').length >= 3);
  await page.waitForTimeout(400);
  check('signatures: the history unreadable: no marks either way', await f.evaluate(() => document.querySelector('.sigs').hidden && window.__videos.marks === null));
  await page.close();

  // ---- other records, no host ----
  ({ page, f, until } = await open(ctx, 's=song'));
  check('not a video: says so', await until(() => document.getElementById('v').dataset.state === 'notvideo' && /isn't a video/.test(document.querySelector('h1').textContent)));
  await page.close();
  ({ page, f, until } = await open(ctx, 's=webm'));
  check('another format: says it doesn\'t play it yet', await until(() => /stored as "webm", which this tile doesn't play yet/.test(document.getElementById('v').innerText)));
  await page.close();
  // opened alone (U4): the banner standing still, the two videos to try, each with Open in Raku, its address and size
  for (const w of ['wide', 'phone']) {
    ({ page, f, until } = await open(ctx, 's=none', w));
    check(`opened alone (${w}): what Clips is`, await until(() => document.getElementById('v').dataset.state === 'nohost' && /renderer tile/.test(document.getElementById('v').innerText), 6000));
    const alone = await until(() => { const img = document.querySelector('.alone-pic'); return img && img.complete && img.naturalWidth ? {
      pic: [img.getAttribute('src'), img.naturalWidth, img.naturalHeight, Math.round(img.getBoundingClientRect().width)],
      tries: [...document.querySelectorAll('.tries li')].map((li) => ({ text: li.querySelector('div').textContent, href: li.querySelector('a').href, target: li.querySelector('a').target,
        rel: li.querySelector('a').rel, addr: li.querySelector('.addr').textContent, about: li.querySelector('.about').textContent })),
      text: document.getElementById('v').innerText, h1: document.querySelector('h1').textContent, title: document.title,
      small: [...document.querySelectorAll('.small')].map((p) => ({ text: p.textContent, links: [...p.querySelectorAll('a')].map((a) => [a.textContent, a.href, a.target, a.rel]) })),
      wide: Math.max(...[...document.querySelectorAll('#v *')].map((e) => e.getBoundingClientRect().right)) - innerWidth, scrollW: document.documentElement.scrollWidth - innerWidth } : null; });
    check(`...(${w}) the banner, from the tile's own files`, alone && alone.pic[0] === './banner.png' && alone.pic[1] > 0, JSON.stringify(alone?.pic));
    check(`...(${w}) two videos to try`, alone && alone.tries.length === 2 && alone.tries[0].text === 'Fruits of My Labor, Waxahatchee, live at Red Rocks, 2022'
      && alone.tries[1].text === 'One More Short Song, the Otis Taylor Band, live at Dazzle, Denver, 2017', JSON.stringify(alone?.tries.map((t) => t.text)));
    check(`...(${w}) each: Open in Raku in a new window, no opener, its address and size line`, alone && alone.tries.every((t) => t.target === '_blank' && t.rel === 'noopener noreferrer'
      && t.href === `https://raku.lexicographer.space/#t=${encodeURIComponent(t.addr)}&a=0`) && alone.tries.map((t) => t.about).join('|') === '1:20 · 34.4 MB to watch · 2.8 MB to listen|4:37 · 71.8 MB to watch · 9.9 MB to listen'
      && alone.tries[0].addr === 'at://pyxorium.com/cafe.thunderbird.video.track/3n3dr2mezr2oa' && alone.tries[1].addr === 'at://pyxorium.com/cafe.thunderbird.video.track/3n3falxkk4kp4', JSON.stringify(alone?.tries));
    check(`...(${w}) "Or paste a video's address", and the renderer tiles post`, alone && /Or paste a video's address into Raku's address box\./.test(alone.text) && /Renderer tiles on thunderbird\.cafe/.test(alone.text));
    // the name and the owner's words (claude/clips-rename-plan.md, T1, T3, T4)
    check(`...(${w}) its name: Clips (heading and page title)`, alone && alone.h1 === 'Clips' && alone.title === 'Clips' && !/Videos/.test(alone.text), JSON.stringify([alone?.h1, alone?.title]));
    check(`...(${w}) what it is and what it checks, in two paragraphs`, alone && alone.text.includes("This is a renderer tile: it runs in a host and plays videos that live in people's atproto accounts. Clips holds no video itself.")
      && alone.text.includes("Clips then checks every imagery and sound piece against its own address (its CID), and plays them. \"Listen only\" fetches just the video's sound."));
    const SQ = 'https://raku.lexicographer.space/#t=at%3A%2F%2Fthunderbird.cafe%2Fing.dasl.masl%2F3n3aakxwtwswp&a=0';
    check(`...(${w}) the small print: MUXL linked to its spec, the squirrel opened in Raku (without Clips)`, alone && alone.small.length === 2
      && JSON.stringify(alone.small[0].links) === JSON.stringify([['MUXL ↗', 'https://dasl.ing/muxl.html', '_blank', 'noopener noreferrer'], ['the MUXL squirrel ↗', SQ, '_blank', 'noopener noreferrer']])
      && /Raku runs those as they are, without Clips\./.test(alone.small[0].text), JSON.stringify(alone?.small));
    check(`...(${w}) the renderer tiles post in its own paragraph`, alone && alone.small[1].links.length === 1 && alone.small[1].links[0][0] === 'Renderer tiles on thunderbird.cafe ↗', JSON.stringify(alone?.small[1]));
    check(`...(${w}) nothing cut off at the side`, alone && alone.wide <= 1 && alone.scrollW <= 0, JSON.stringify({ wide: alone?.wide, scrollW: alone?.scrollW }));
    await page.locator('#f').screenshot({ path: path.join(SHOTS, `video-alone-${w}.png`) });
    await page.close();
  }

  // ---- the post slot ----
  ({ page, f, until } = await open(ctx, '', 'slot'));
  await until(() => document.querySelectorAll('.cell').length === 80);
  check('a post slot (438 × 246): the small layout', await f.evaluate(() => document.getElementById('v').classList.contains('is-small')));
  const lay = await f.evaluate(() => {
    const W = innerWidth, H = innerHeight, r = (s) => document.querySelector(s).getBoundingClientRect();
    const ctls = [...document.querySelectorAll('.bar .ctl')].map((b) => b.getBoundingClientRect());
    return { W, H, title: r('.titlebox b'), bar: r('.bar'), ctls, big: r('.big') };
  });
  check('...the top right left clear for the host\'s buttons', lay.title.right <= lay.W - 84, JSON.stringify(lay.title));
  check('...every control inside the frame', lay.ctls.every((c) => c.left >= 0 && c.right <= lay.W + 0.5 && c.bottom <= lay.H + 0.5));
  check('...the play button in the middle', Math.abs((lay.big.left + lay.big.right) / 2 - lay.W / 2) < 2);
  await page.locator('#f').screenshot({ path: path.join(SHOTS, 'video-slot.png') });
  await click(f, '.big');
  check('...and it plays there', await until(() => document.getElementById('video').currentTime > 1));
  await page.close();

  check('no errors in the page or the tile', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  server.kill();
  console.log(`\n${pass} pass, ${fail} fail`);
  process.exitCode = fail ? 1 : 0;
}
