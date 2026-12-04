// The video renderer, "Clips" (called Videos until Nov 29; video\tile\, claude/muxl-concert-plan.md): what it shows for what its host sends
// (view.js: the card's lines, the credits and links, the MUXL section read and checked, index.json checked against
// the record), the player's plain rules (which second a time is in, what to have in hand, which tracks Listen only
// plays), the answers to its piece and picture requests, its colours kept in step with the other renderers, its page
// (the data protocol from the host; only piece, picture and link requests sent; no network of its own), and
// publishing it with --video.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  readVideo, readMuxl, checkIndex, pieceAt, wanted, tracksFor, readPieceAnswer, readPicture, firstLook, sizeLine, safeLink,
  longDate, formatTime, formatSize, licenseName, VIDEO, LOOKS, AHEAD, PIECE_ERRORS, PIECE_MAX_BYTES, TRY_VIDEOS, rakuLink, PLAYER_LINE, MUXL_SPEC, SQUIRREL,
} from '../video/tile/view.js';
import { TRY_SONGS, rakuLink as tracksRakuLink } from '../track/tile/view.js';
import { runPublish, ACCOUNT, RESERVED_KEYS } from '../scripts/publish.mjs';
import { VIDEO_TILES, ROOT } from '../scripts/tiles.mjs';
import { createFakePds } from './fake-pds.mjs';

const P = 'did:plc:rqbqpaaluty5v47jwciowpik';
const N = 80;
// Stand-in addresses: base32, no 0, 1, 8 or 9 (as real CIDs).
const cid = (tag, i = 0) => `bafkrei${tag}${'a'.repeat(52 - tag.length - String(i).length)}${String(i).replace(/[0189]/g, (d) => 'wxyz'['0189'.indexOf(d)])}`;
const blob = (c, size, mimeType = 'application/octet-stream') => ({ $type: 'blob', ref: { $link: c }, mimeType, size });
const muxl = (over = {}) => ({
  index: blob(cid('index'), 58000, 'application/json'),
  header: blob(cid('header'), 95000, 'video/mp4'),
  flat: { cid: cid('flat'), size: 36332500 },
  tracks: [
    { kind: 'video', codec: 'avc1.64001f', init: blob(cid('vinit'), 691, 'video/mp4'), segments: Array.from({ length: N }, (_, g) => blob(cid('v', g), 400000 + g)) },
    { kind: 'audio', codec: 'mp4a.40.2', init: blob(cid('ainit'), 620, 'video/mp4'), segments: Array.from({ length: N }, (_, g) => blob(cid('a', g), 37000)) },
  ],
  ...over,
});
const concert = (value = {}, over = {}) => ({
  uri: `at://${P}/${VIDEO}/3n3cvideoaaa2`, cid: 'bafyreirecord', did: P, handle: 'pyxorium.com', collection: VIDEO, rkey: '3n3cvideoaaa2',
  value: { $type: VIDEO, title: 'Fruits of My Labor', artist: 'Waxahatchee', album: 'Saint Cloud tour', durationMs: 80000, width: 1280, height: 720, format: 'muxl', muxl: muxl(),
    poster: blob(cid('poster'), 67000, 'image/jpeg'), imageBlob: blob(cid('card'), 93000, 'image/jpeg'),
    credits: [{ role: 'Written by', name: 'Lucinda Williams' }, { role: 'Opening for', name: 'Jason Isbell and the 400 Unit' }],
    links: [{ label: 'Waxahatchee', url: 'https://www.waxahatchee.com/' }, { label: 'Red Rocks Amphitheatre', url: 'https://www.redrocksonline.com/' }],
    recording: { date: '2022-05-03', venue: 'Red Rocks Amphitheatre', place: 'Morrison, CO', source: 'A phone in the audience' },
    tags: ['event:concert', 'lang:en'], contentRights: { creditLine: 'Filmed by @pyxorium.com from the audience' },
    createdAt: '2026-11-28T20:00:00.000Z', ...value }, ...over,
});
// index.json as make-media.mjs writes it, for the record above.
const indexFor = (m) => ({ muxl: 1, gops: N, duration: 80, tracks: m.tracks.map((t) => ({
  kind: t.kind, codec: t.codec, mime: `${t.kind}/mp4; codecs="${t.codec}"`, init: { cid: t.init.ref.$link },
  segments: t.segments.map((s, g) => ({ cid: s.ref.$link, start: t.kind === 'video' ? g : g * 1.002667, duration: t.kind === 'video' ? 1 : 1.002667 })) })) });

test('the concert: the card\'s lines as the song posts, the one-line name, the credits (names only), two links', () => {
  const v = readVideo(concert());
  assert.equal(v.kind, 'video');
  assert.equal(v.title, 'Fruits of My Labor');
  assert.equal(v.line, 'Waxahatchee · Red Rocks Amphitheatre, Morrison, CO · May 3, 2022 · 1:20');
  assert.equal(v.oneLine, 'Waxahatchee – Fruits of My Labor (live at Red Rocks Amphitheatre, May 3, 2022)');
  assert.equal(v.by, '@pyxorium.com');
  assert.deepEqual(v.credits, [['By', 'Waxahatchee'], ['Written by', 'Lucinda Williams'], ['Opening for', 'Jason Isbell and the 400 Unit'],
    ['Where', 'Red Rocks Amphitheatre, Morrison, CO'], ['When', 'May 3, 2022'], ['Recorded on', 'A phone in the audience'], ['Part of', 'Saint Cloud tour'],
    ['Credit', 'Filmed by @pyxorium.com from the audience'], ['Player', 'Clips, a player tile chosen by the app showing this video']]);
  assert.deepEqual(v.links, [{ label: 'Waxahatchee', href: 'https://www.waxahatchee.com/', host: 'waxahatchee.com' },
    { label: 'Red Rocks Amphitheatre', href: 'https://www.redrocksonline.com/', host: 'redrocksonline.com' }]);
  assert.deepEqual([v.width, v.height, v.duration], [1280, 720, 80]);
  assert.deepEqual(v.poster, { cid: cid('poster') });
  assert.equal(v.muxl.gops, N);
  assert.deepEqual(v.muxl.tracks.map((t) => [t.kind, t.codec, t.segments.length]), [['video', 'avc1.64001f', N], ['audio', 'mp4a.40.2', N]]);
  assert.equal(v.audioBytes, 620 + 37000 * N);
  assert.equal(v.bytes, 691 + 620 + 37000 * N + Array.from({ length: N }, (_, g) => 400000 + g).reduce((a, b) => a + b, 0));
  assert.equal(sizeLine(v), '33.3 MB to watch · 2.8 MB to listen · fetched a second at a time');
});

test('any event, not only music: "By" and "Part of"; the length from durationMs; rights from contentRights', () => {
  const talk = readVideo(concert({ title: 'Why tiles?', artist: 'A. Speaker', album: 'A conference, 2026', durationMs: 1_234_567, credits: [{ role: 'Host', name: 'B. Host' }],
    recording: { date: '2026-10-01', venue: 'A hall', place: 'Somewhere' }, contentRights: { license: 'place.stream.metadata.contentRights#cc-by_4__0', copyrightYear: 2026, copyrightNotice: '© A. Speaker' } }));
  assert.deepEqual(talk.credits.slice(0, 2), [['By', 'A. Speaker'], ['Host', 'B. Host']]);
  assert.ok(talk.credits.some(([k, x]) => k === 'Part of' && x === 'A conference, 2026'));
  assert.ok(talk.credits.some(([k, x]) => k === 'License' && x === 'CC BY 4.0'));
  assert.ok(talk.credits.some(([k, x]) => k === 'Copyright' && x === '© A. Speaker 2026'));
  assert.equal(talk.duration, 1234.567);
  assert.equal(talk.line, 'A. Speaker · A hall, Somewhere · October 1, 2026 · 20:34');
  assert.equal(readVideo(concert({ durationMs: undefined, duration: 80 })).duration, 0, 'the old seconds field is not read');
  assert.equal(licenseName('https://example.org/my-license'), 'https://example.org/my-license');
  assert.equal(licenseName('place.stream.metadata.contentRights#all-rights-reserved'), 'All rights reserved');
});

test('links: https only (no javascript:, http: or a user name), at most four; anything else read carefully', () => {
  const v = readVideo(concert({ links: [{ label: 'x', url: 'javascript:alert(1)' }, { label: 'y', url: 'http://plain.example/' }, { label: 'z', url: 'https://u:p@evil.example/' },
    { label: '', url: 'https://nolabel.example/' }, { label: 'ok', url: 'https://ok.example/a' }, { label: 'fifth', url: 'https://five.example/' }] }, { handle: 'not a handle' }));
  assert.deepEqual(v.links.map((l) => l.label), []);
  assert.equal(v.by, P, 'the DID when the handle is not one');
  assert.equal(safeLink('https://redrocksonline.com'), 'https://redrocksonline.com/');
  const w = readVideo(concert({ links: [{ label: 'ok', url: 'https://ok.example/a' }] }));
  assert.deepEqual(w.links.map((l) => l.href), ['https://ok.example/a']);
  assert.equal(longDate('2022-05'), 'May 2022');
  assert.equal(longDate('2022-13-40'), '2022');
  assert.equal(formatTime(80), '1:20');
  assert.equal(formatTime(3852), '1:04:12');
  assert.equal(formatSize(440 * 1024), '440 KB');
});

test('not a video, another format, a MUXL section it can\'t use', () => {
  assert.deepEqual(readVideo({ collection: 'cafe.thunderbird.audio.track', value: { title: 'A song' } }), { kind: 'notvideo', collection: 'cafe.thunderbird.audio.track' });
  assert.deepEqual(readVideo(null), { kind: 'notvideo', collection: null });
  const webm = readVideo(concert({ format: 'webm', muxl: undefined }));
  assert.equal(webm.kind, 'video');
  assert.equal(webm.format, 'webm');
  assert.equal(webm.muxl, null);
  const bad = (m) => readMuxl(muxl(m));
  assert.ok(readMuxl(muxl()));
  assert.equal(bad({ index: undefined }), null);
  assert.equal(bad({ tracks: [muxl().tracks[0]] }), null, 'no audio track');
  assert.equal(bad({ tracks: [muxl().tracks[0], { ...muxl().tracks[1], segments: muxl().tracks[1].segments.slice(1) }] }), null, 'tracks of different lengths');
  assert.equal(bad({ tracks: [{ ...muxl().tracks[0], segments: [blob(cid('big'), PIECE_MAX_BYTES + 1)] }, muxl().tracks[1]] }), null, 'a piece over 1 MB');
  assert.equal(bad({ tracks: [{ ...muxl().tracks[0], codec: 'avc1"><script>' }, muxl().tracks[1]] }), null, 'a codec string that is not one');
  assert.equal(bad({ tracks: [{ ...muxl().tracks[0], segments: [{ ref: { $link: 'not-a-cid' }, size: 5 }] }, muxl().tracks[1]] }), null);
});

test('index.json is checked against the record: the same pieces in the same order; the times from the video track', () => {
  const m = readMuxl(muxl());
  const t = checkIndex(indexFor(muxl()), m);
  assert.equal(t.starts.length, N);
  assert.deepEqual(t.starts.slice(0, 3), [0, 1, 2]);
  assert.equal(t.ends[N - 1], 80);
  assert.ok(Math.abs(t.duration - 80 * 1.002667) < 1e-6, 'the longer track decides the duration');
  assert.deepEqual(t.tracks.map((x) => x.mime), ['video/mp4; codecs="avc1.64001f"', 'audio/mp4; codecs="mp4a.40.2"']);
  const swapped = indexFor(muxl());
  [swapped.tracks[0].segments[3], swapped.tracks[0].segments[4]] = [swapped.tracks[0].segments[4], swapped.tracks[0].segments[3]];
  assert.throws(() => checkIndex(swapped, m), /piece 4 isn't the record's/);
  assert.throws(() => checkIndex({ ...indexFor(muxl()), gops: 79 }, m), /doesn't list the record's pieces/);
  assert.throws(() => checkIndex({ hello: 1 }, m), /isn't MUXL's/);
  const odd = indexFor(muxl());
  odd.tracks[0].mime = 'video/mp4; codecs="x"><img src=y>';
  assert.equal(checkIndex(odd, m).tracks[0].mime, 'video/mp4; codecs="avc1.64001f"', 'an odd mime string is replaced by one made from the record');
});

test('the player\'s rules: the second a time is in, what to have in hand (watched + 2 to start, + 5 once it is in; Listen only + 4), which tracks', () => {
  const starts = Array.from({ length: N }, (_, g) => g);
  assert.equal(pieceAt(starts, 0), 0);
  assert.equal(pieceAt(starts, 0.99), 0);
  assert.equal(pieceAt(starts, 1), 1);
  assert.equal(pieceAt(starts, 79.9), 79);
  assert.deepEqual(AHEAD, { watch: 2, listen: 4, grown: 5 });
  assert.deepEqual(wanted(0, N, AHEAD.watch), [0, 1, 2]);
  assert.deepEqual(wanted(78, N, AHEAD.watch), [78, 79]);
  assert.deepEqual(wanted(10, N, AHEAD.listen), [10, 11, 12, 13, 14]);
  const m = readMuxl(muxl());
  assert.deepEqual(tracksFor('watch', m), [0, 1]);
  assert.deepEqual(tracksFor('listen', m), [1]);
});

test('answers: a piece\'s bytes or a known error word, only for the record shown; the poster\'s picture', () => {
  const from = `at://${P}/${VIDEO}/3n3cvideoaaa2`;
  const bytes = new ArrayBuffer(8);
  assert.deepEqual(readPieceAnswer({ gotPiece: cid('v', 3), from, bytes }, from), { cid: cid('v', 3), kind: 'bytes', bytes, source: null });
  assert.deepEqual(readPieceAnswer({ gotPiece: cid('v', 3), from, error: 'too-many' }, from), { cid: cid('v', 3), kind: 'error', error: 'too-many' });
  assert.equal(readPieceAnswer({ gotPiece: cid('v', 3), from, error: 'whatever' }, from).error, 'not-found');
  assert.equal(readPieceAnswer({ gotPiece: cid('v', 3), from: 'at://someone/else', bytes }, from), null);
  assert.equal(readPieceAnswer({ gotPiece: cid('v', 3), from, bytes: 'nope' }, from).kind, 'error');
  for (const w of ['not-allowed', 'too-many', 'too-big', 'changed', 'not-found', 'no-answer', 'mismatch', 'cant-play']) assert.ok(PIECE_ERRORS[w], w);
  const asked = { cid: cid('poster'), from };
  assert.deepEqual(readPicture({ gotPicture: cid('poster'), from, type: 'image/jpeg', bytes }, asked), { ok: true, type: 'image/jpeg', bytes });
  assert.deepEqual(readPicture({ gotPicture: cid('poster'), from, error: 'too-big' }, asked), { ok: false });
  assert.equal(readPicture({ gotPicture: cid('card'), from, type: 'image/jpeg', bytes }, asked), null);
});

test('the alone page\'s small print: MUXL\'s spec, and the squirrel opened in Raku (claude/clips-rename-plan.md, T4)', () => {
  assert.equal(MUXL_SPEC, 'https://dasl.ing/muxl.html');
  assert.equal(SQUIRREL, 'at://thunderbird.cafe/ing.dasl.masl/3n3aakxwtwswp');
  assert.equal(rakuLink(SQUIRREL), 'https://raku.lexicographer.space/#t=at%3A%2F%2Fthunderbird.cafe%2Fing.dasl.masl%2F3n3aakxwtwswp&a=0');
});

test('Credits ends with who plays it (U3), for any video; opened alone, two videos to try in Raku (U4)', () => {
  for (const v of [readVideo(concert()), readVideo(concert({ credits: [], contentRights: undefined, recording: undefined, artist: '' }))]) {
    assert.deepEqual(v.credits.at(-1), ['Player', 'Clips, a player tile chosen by the app showing this video']);
  }
  assert.equal(PLAYER_LINE, 'Clips, a player tile chosen by the app showing this video');
  assert.deepEqual(TRY_VIDEOS.map((t) => [t.title, t.uri, t.about]), [
    ['Fruits of My Labor', 'at://pyxorium.com/cafe.thunderbird.video.track/3n3dr2mezr2oa', '1:20 · 34.4 MB to watch · 2.8 MB to listen'],
    ['One More Short Song', 'at://pyxorium.com/cafe.thunderbird.video.track/3n3falxkk4kp4', '4:37 · 71.8 MB to watch · 9.9 MB to listen']]);
  for (const t of TRY_VIDEOS) {
    assert.equal(rakuLink(t.uri), tracksRakuLink(t.uri), "Tracks' link, as it is (step 3)");
    assert.equal(rakuLink(t.uri), `https://raku.lexicographer.space/#t=${encodeURIComponent(t.uri)}&a=0`);
    assert.ok(t.uri.startsWith(`at://pyxorium.com/${VIDEO}/`));
  }
  assert.ok(TRY_SONGS.length, 'the pattern copied');
});

test('the looks: the squirrel tile\'s five, Original first; remembered', () => {
  assert.deepEqual(LOOKS.map((l) => l.id), ['original', 'bw', 'sepia', 'polaroid', 'noir']);
  assert.equal(firstLook('noir'), 'noir');
  assert.equal(firstLook('disco'), 'original');
  assert.equal(firstLook(null), 'original');
  const css = readFileSync(join(ROOT, 'video', 'tile', 'video.css'), 'utf8');
  for (const l of LOOKS.slice(1)) assert.ok(css.includes(`.v.look-${l.id} #video`), l.id);
});

test('its colours are the other renderers\': the :root line is the same', () => {
  const rootOf = (f) => (readFileSync(join(ROOT, f), 'utf8').match(/:root \{[^}]*--accent[^}]*\}/) || [''])[0];
  assert.ok(rootOf('place/tile/place.css'));
  assert.equal(rootOf('video/tile/video.css'), rootOf('place/tile/place.css'));
});

test('the page: off the network; the data protocol from the host; it only asks for pieces, the poster and links', () => {
  const html = readFileSync(join(ROOT, 'video', 'tile', 'index.html'), 'utf8');
  assert.match(html, /http-equiv="Content-Security-Policy" content="[^"]*connect-src 'self'/);
  assert.match(html, /media-src 'self' blob:/);
  assert.match(html, /script-src 'self'/);
  assert.deepEqual([...html.matchAll(/<link rel="modulepreload" href="\.\/([^"]+)"/g)].map((m) => m[1]), ['video.js', 'view.js', 'cid.js']);
  const js = readFileSync(join(ROOT, 'video', 'tile', 'video.js'), 'utf8');
  assert.match(js, /import\('\/\.well-known\/web-tiles\/data\.js'\)/);
  assert.ok(js.indexOf('addDataHandler(onPayload)') < js.indexOf('api.listen()'), 'the handler is added before listen()');
  assert.deepEqual([...new Set([...js.matchAll(/ask\(\{ (\w+):/g)].map((m) => m[1]))].sort(), ['link', 'picture', 'piece']);
  assert.ok(!/fetch\(|XMLHttpRequest|WebSocket|window\.open|target: '_blank'[^)]*\b(href: l)/.test(js.replace(/function fetchFile[^\n]*|fetchFile\(/g, '')), 'no network of its own');
  assert.ok(js.includes('cidFromDigest(await sha256(u8))'), 'every file checked against its address in the tile too');
  for (const f of ['video.js', 'view.js']) assert.ok(!/innerHTML/.test(readFileSync(join(ROOT, 'video', 'tile', f), 'utf8')), `${f}: drawn with DOM calls only`);
  for (const f of [...VIDEO_TILES['video-renderer'].files, ...VIDEO_TILES['video-renderer'].cards]) assert.ok(readFileSync(join(ROOT, 'video', 'tile', f)).length > 0, f);
});

test('--video: one tile from thunderbird.cafe, with its card pictures; it prints the pin for video records', async () => {
  assert.ok(!RESERVED_KEYS.includes('video-renderer'));
  const pds = createFakePds({ did: ACCOUNT, handle: 'thunderbird.cafe' });
  let published = { accounts: { 'thunderbird.cafe': ACCOUNT }, 'track-renderer': { uri: `at://${ACCOUNT}/ing.dasl.masl/3n2sma5syva2d`, cid: 'bafy-tr' } };
  const logs = [];
  const opts = {
    fetchImpl: pds.fetchImpl, log: (s) => logs.push(s), ask: async () => 'y', askHidden: async () => 'right-password',
    readPublished: () => published, writePublished: (o) => { published = o; },
    now: () => '2026-11-28T12:00:00.000Z', tiles: VIDEO_TILES,
  };
  const dry = await runPublish({ ...opts, dryRun: true });
  assert.deepEqual(dry.plan.map((t) => t.id), ['video-renderer']);
  const r = await runPublish(opts);
  assert.equal(r.changed, true);
  const t = published['video-renderer'];
  const value = pds.records.get(`ing.dasl.masl/${t.uri.split('/').pop()}`).value;
  assert.equal(value.tile.name, 'Clips');
  assert.equal(value.tile.generator, 'Clips', 'its name and generator: Clips (claude/clips-rename-plan.md)');
  assert.deepEqual(value.tile.sizing, { width: 960, height: 540 });
  assert.deepEqual(Object.keys(value.tile.resources).sort(), ['/', '/banner.png', '/cid.js', '/icon.png', '/video.css', '/video.js', '/view.js']);
  assert.equal(published['track-renderer'].uri, `at://${ACCOUNT}/ing.dasl.masl/3n2sma5syva2d`, 'Tracks\' entry untouched');
  assert.ok(logs.some((l) => l.includes(`RENDERERS ('${VIDEO}'): uri '${t.uri}', cid '${t.cid}'`)), 'it prints the pin for Raku');
});

// ---- signatures (S2PA, claude/s2pa-video-plan.md S8 to S11, S23) ----
import { readSignedAnswer, secondMark, secondsList, signedWords, showsSignature } from '../video/tile/view.js';

test('a host\'s signature answer: whose (a DID), its handle and key name, or one of four errors; anything else ignored', () => {
  const from = 'at://did:plc:joer5rzmwgec3dkr4srfmq45/cafe.thunderbird.video.track/3abc';
  assert.deepEqual(readSignedAnswer({ pieceSigned: 'bafkreia', from, signed: { by: 'did:plc:joer5rzmwgec3dkr4srfmq45', handle: 'thunderbirdwine.bsky.social', key: 's2pa' } }, from),
    { cid: 'bafkreia', ok: true, by: 'did:plc:joer5rzmwgec3dkr4srfmq45', handle: 'thunderbirdwine.bsky.social', key: 's2pa' });
  assert.deepEqual(readSignedAnswer({ pieceSigned: 'bafkreia', from, signed: { error: 'not-listed' } }, from), { cid: 'bafkreia', ok: false, error: 'not-listed' });
  assert.equal(readSignedAnswer({ pieceSigned: 'bafkreia', from, signed: { error: 'what' } }, from).error, 'broken', 'an unknown error counts as broken');
  assert.equal(readSignedAnswer({ pieceSigned: 'bafkreia', from: 'at://someone/else', signed: { error: 'unsigned' } }, from), null, 'another record\'s');
  assert.equal(readSignedAnswer({ pieceSigned: 'bafkreia', from, signed: { by: 'javascript:alert(1)' } }, from), null, 'not a DID');
  const odd = readSignedAnswer({ pieceSigned: 'bafkreia', from, signed: { by: 'did:key:zQ3sh', handle: '<b>x</b>', key: 'a b' } }, from);
  assert.equal(odd.handle, null); assert.equal(odd.key, null);
  assert.equal(readSignedAnswer({ gotPiece: 'bafkreia', from }, from), null);
});

test('a second\'s mark: blue only when every piece fetched for it is signed, pink-red when any isn\'t (S9)', () => {
  const ok = { ok: true }, no = { ok: false, error: 'unsigned' }, nc = { ok: false, error: 'not-checked' };
  assert.equal(secondMark([ok, ok], 2), 'yes');
  assert.equal(secondMark([undefined, ok], 1), 'yes', 'Listen only: the sound piece alone');
  assert.equal(secondMark([ok], 2), '', 'the picture\'s answer not in yet');
  assert.equal(secondMark([ok, no], 2), 'no');
  assert.equal(secondMark([no], 1), 'no');
  assert.equal(secondMark([nc, ok], 2), '', 'the host couldn\'t check: no mark either way');
  assert.equal(secondMark([], 0), '');
});

test('the Credits box\'s words (S23): whose, how many seconds checked, which aren\'t signed', () => {
  const s = { by: 'did:plc:joer5rzmwgec3dkr4srfmq45', handle: 'thunderbirdwine.bsky.social', key: 's2pa' };
  const all = signedWords(Array(76).fill('yes'), s);
  assert.equal(all.title, 'Signed by thunderbirdwine.bsky.social');
  assert.equal(all.count, 'all 76 seconds checked');
  assert.match(all.lines[0], /listed in its DID document \(as #s2pa\) when this video was published/);
  assert.equal(all.lines.length, 1); assert.equal(all.some, false);
  const early = signedWords([...Array(31).fill('yes'), ...Array(45).fill('')], s);
  assert.equal(early.count, '31 of 76 seconds checked so far');
  const marks = Array(76).fill('yes'); marks[11] = 'no'; marks[39] = 'no';
  const some = signedWords(marks, s);
  assert.equal(some.count, '74 of 76 seconds checked; seconds 12 and 40 not signed');
  assert.equal(some.some, true); assert.match(some.lines[1], /still plays/);
  assert.equal(signedWords(marks, { by: 'did:key:zQ3shX', handle: null, key: null }).title, 'Signed by did:key:zQ3shX');
  assert.equal(secondsList([2]), 'second 3');
  assert.equal(secondsList([2, 11, 39]), 'seconds 3, 12 and 40');
  assert.equal(secondsList([0, 1, 2, 3, 4, 5, 6]), 'seconds 1, 2, 3, 4, 5 and 2 more');
});

test('signatures that are there but don\'t check (a key never listed, a broken one) still show, in pink-red; none at all, nothing', () => {
  assert.equal(showsSignature({ ok: true }), true);
  assert.equal(showsSignature({ ok: false, error: 'not-listed' }), true);
  assert.equal(showsSignature({ ok: false, error: 'broken' }), true);
  assert.equal(showsSignature({ ok: false, error: 'unsigned' }), false, 'an unsigned video (the concerts)');
  assert.equal(showsSignature({ ok: false, error: 'not-checked' }), false);
  const w = signedWords(Array(76).fill('no'), null);
  assert.equal(w.title, 'Signatures that don\u2019t check');
  assert.equal(w.count, 'none of 76 seconds checked; seconds 1, 2, 3, 4, 5 and 71 more not signed');
  assert.match(w.lines[0], /none matched a key its signer listed/);
  assert.equal(signedWords(['no', '', ''], null).count, 'none of 3 seconds checked so far; second 1 not signed');
});

// The page names itself (claude/renderer-host-module-plan.md, RH13, RH14): Clips says who checked and who fetched.
import { readHostName, pieceErrorText, HOST_FALLBACK } from '../video/tile/view.js';
test('the host\'s own name: in the signature box and the refusals; without one, "the page showing this video"', () => {
  assert.equal(readVideo(concert({}, { host: { name: 'thunderbird.cafe' } })).host, 'thunderbird.cafe');
  assert.equal(readVideo(concert()).host, null, 'today\'s Raku sends no name');
  for (const bad of [{ name: '' }, { name: 'x'.repeat(65) }, { name: '<b>Raku</b>' }, { name: 'a\nb' }, { name: 5 }, 'Raku', null]) assert.equal(readHostName(bad), null, JSON.stringify(bad));
  assert.equal(readHostName({ name: '  Raku ' }), 'Raku');
  const s = { by: 'did:plc:joer5rzmwgec3dkr4srfmq45', handle: 'thunderbirdwine.bsky.social', key: 's2pa' };
  assert.match(signedWords(Array(76).fill('yes'), s, 'Raku').lines[0], /^Each second carries its own S2PA signature, checked by Raku as it arrives, against a key thunderbirdwine\.bsky\.social listed/);
  assert.match(signedWords(Array(76).fill('yes'), s, 'thunderbird.cafe').lines[0], /checked by thunderbird\.cafe as it arrives/);
  assert.match(signedWords(Array(76).fill('yes'), s).lines[0], /checked by the page showing this video as it arrives/);
  assert.match(signedWords(['yes'], { by: 'did:key:zQ3shX', handle: null, key: null }, 'Raku').lines[0], /checked by Raku as it arrives, by a key that is itself/);
  assert.equal(HOST_FALLBACK, 'the page showing this video');
  assert.equal(pieceErrorText('not-found', 'thunderbird.cafe'), "thunderbird.cafe couldn't fetch the video from its account's server.");
  assert.equal(pieceErrorText('not-found'), "The page showing this video couldn't fetch the video from its account's server.");
  assert.equal(pieceErrorText('not-allowed', 'Raku'), "Raku won't fetch this video's files for this tile.");
  assert.equal(pieceErrorText('too-big', 'Raku'), 'A piece of this video is larger than Raku fetches.');
  assert.equal(pieceErrorText('too-big'), 'A piece of this video is larger than the page showing this video fetches.');
  assert.equal(pieceErrorText('changed', 'Raku'), "A file on the server doesn't match the video's record.");
  assert.equal(pieceErrorText('no-such-word', 'Raku'), "Raku couldn't fetch the video from its account's server.");
  for (const w of Object.keys(PIECE_ERRORS)) assert.ok(!/\bRaku\b/.test(PIECE_ERRORS[w]), `${w}: no host named in the words themselves`);
});

// Where pieces came from (Round B of mixed sources, claude/muxl-mixed-sources-notes.md, MX13 to MX16; owner Dec 4).
import { readSource, sourceCounts, sourcesMixed, sourceHalves, sourcesWords, SOURCE_KINDS } from '../video/tile/view.js';
test('a piece\'s source: { name, kind } with kind pds or other, plain text; anything else ignored', () => {
  const from = `at://${P}/${VIDEO}/3n3cvideoaaa2`;
  const bytes = new ArrayBuffer(8);
  assert.deepEqual(readPieceAnswer({ gotPiece: cid('v', 3), from, bytes, source: { name: 'muxl-pieces-lab.fly.dev', kind: 'other' } }, from).source,
    { name: 'muxl-pieces-lab.fly.dev', kind: 'other' });
  assert.deepEqual(readSource({ name: "  pyxorium.com's PDS ", kind: 'pds' }), { name: "pyxorium.com's PDS", kind: 'pds' });
  for (const bad of [null, 'pds', { name: 'x', kind: 'iroh' }, { name: '', kind: 'pds' }, { name: 'x'.repeat(121), kind: 'pds' }, { name: 4, kind: 'pds' }, { kind: 'other' }])
    assert.equal(readSource(bad), null, JSON.stringify(bad));
  assert.equal(readSource({ name: 'a\u0000b', kind: 'pds' }).name, 'ab');
  assert.deepEqual(SOURCE_KINDS, ['pds', 'other']);
  assert.equal(readPieceAnswer({ gotPiece: cid('v', 3), from, error: 'too-many', source: { name: 'x', kind: 'pds' } }, from).source, undefined, 'errors carry none');
});

test('Round A\'s layout: the line shows, each second\'s halves, the counts and the Credits words', () => {
  const tracks = [{ kind: 'video' }, { kind: 'audio' }];
  const app = { name: 'muxl-pieces-lab.fly.dev', kind: 'other' }, pds = { name: "pyxorium.com's PDS", kind: 'pds' };
  const by = Array.from({ length: 76 }, (_, g) => (g >= 20 && g <= 29 ? [pds, pds] : g === 40 ? [pds, app] : g === 50 ? [app, pds] : [app, app]));
  assert.equal(sourcesMixed(by), true);
  assert.deepEqual(sourceHalves(by[19], tracks), ['other', 'other']);
  assert.deepEqual(sourceHalves(by[20], tracks), ['pds', 'pds']);
  assert.deepEqual(sourceHalves(by[40], tracks), ['pds', 'other'], '40s (as the log names it): its picture from the PDS (left), its sound from the app');
  assert.deepEqual(sourceHalves(by[50], tracks), ['other', 'pds'], '50s: its sound from the PDS (right)');
  assert.deepEqual(sourceHalves([undefined, app], tracks), ['', 'other'], 'Listen only: the sound half alone');
  assert.deepEqual(sourceHalves([app, pds], [{ kind: 'audio' }, { kind: 'video' }]), ['pds', 'other'], 'by kind, not by order');
  assert.deepEqual(sourceCounts(by), [{ ...app, count: 130 }, { ...pds, count: 22 }]);
  const w = sourcesWords(by, true, 'Raku');
  assert.equal(w.head, 'where each second\u2019s pieces came from');
  assert.deepEqual(w.rows, [{ kind: 'other', text: 'muxl-pieces-lab.fly.dev, 130 pieces' }, { kind: 'pds', text: "pyxorium.com's PDS, 22 pieces" }]);
  assert.equal(w.line, 'The line above each second shows it: picture on the left, sound on the right. Raku checked every piece against its address as it arrived, whichever place sent it.');
  assert.equal(sourcesWords(by, false, 'Raku').head, 'where each second\u2019s pieces came from, so far');
  assert.match(sourcesWords(by, true).line, /\. The page showing this video checked every piece/);
  assert.equal(sourcesWords([[app], [pds]], true).rows[0].text, 'muxl-pieces-lab.fly.dev, 1 piece');
});

test('one source, or none named: no line', () => {
  const pds = { name: "pyxorium.com's PDS", kind: 'pds' };
  assert.equal(sourcesMixed(Array.from({ length: 76 }, () => [pds, pds])), false, 'every piece from the PDS');
  assert.equal(sourcesMixed(Array.from({ length: 76 }, () => [])), false, 'a host that names no source (renderer-host 0.2.0, the blog)');
  assert.equal(sourcesMixed([[pds], [{ name: 'meadow.us-east.host.bsky.network', kind: 'pds' }]]), true, 'two differently named places count as two');
  const css = readFileSync(join(ROOT, 'video', 'tile', 'video.css'), 'utf8');
  for (const sel of ['.srcs', '.src i.pds', '.src i.other', '.sheet .sources']) assert.ok(css.includes(sel), sel);
  assert.match(css, /\.srcs \{[^}]*top: 5px; height: 3px/, 'above the cells (9 px), clear of the signature line (19 px)');
});
