// view.js: what the video renderer ("Videos") shows for what its host sent, and the plain rules its player follows
// (claude/muxl-concert-plan.md). No DOM here, so it runs in Node for the tests (test/video.test.mjs); video.js draws it
// and plays it.
//
// The host (Raku, or any page that speaks the tiles spec's data protocol, tp-data) sends one payload:
//   { uri, cid, did, handle, collection, rkey, value, host }
// host (optional, since Dec 2026; claude/renderer-host-module-plan.md, RH13): { name }, the host's own name ("Raku",
// "thunderbird.cafe"), used where Clips says who checked or fetched; without one, "the page showing this video".
// value is a cafe.thunderbird.video.track record exactly as stored (lexicon in pyxorium/video-tracks): title, artist,
// album, durationMs, width, height, format ("muxl"), muxl { index, header, flat { cid, size }, tracks [{ kind, codec,
// init, segments }] }, poster, imageBlob, credits [{ role, name }], links [{ label, url }], recording { date, venue,
// place, … }, contentRights { creator, copyrightNotice, copyrightYear, license, creditLine }. Every media file is a
// blob of the record.
//
// A renderer has no network of its own, so it asks the host for each file it needs:
//   tile → host   { piece: "<blob cid>", from: "<record uri>" }      a media file the record lists (index.json, an init,
//   host → tile   { gotPiece: "<cid>", from, bytes }                  a piece): the host fetches it from the record's
//                 or { gotPiece, from, error }                         account, checks its address and hands the bytes over
//   tile → host   { picture: "<blob cid>", from }                    the poster (as Places' and Tracks' pictures)
//   host → tile   { gotPicture, from, type, bytes }  or  { gotPicture, from, error }
//   tile → host   { link: "https://…", from }                        one of the record's links: the host asks the viewer
//                                                                     before opening it (a tile can't open pages itself)
// The tile checks every file against its address again before using it (the seconds light up on the progress bar).

export const VIDEO = 'cafe.thunderbird.video.track';
export const KINDS = [VIDEO];
export const FORMATS = ['muxl'];
// The looks (CSS only: how the video is shown; the pieces stay the same bytes). The squirrel tile's five.
export const LOOKS = Object.freeze([
  { id: 'original', name: 'Original' },
  { id: 'bw', name: 'Black & white' },
  { id: 'sepia', name: 'Sepia' },
  { id: 'polaroid', name: 'Polaroid' },
  { id: 'noir', name: 'Noir' },
]);
// How many seconds after the one being watched are asked for, together with it (claude/video-tile-lessons.md: the
// piece being watched and the next two, asked for together, kept the squirrel smooth on the owner's connection).
// Listen only fetches only the small audio pieces, so it looks further ahead.
// Once the second being watched is in, both look five ahead: a slow answer from the account's server now and then ate
// the short lead and the picture skipped (live test, Nov 28); the short lead stays for a quick start and a quick jump.
export const AHEAD = Object.freeze({ watch: 2, listen: 4, grown: 5 });
export const PIECE_MAX_BYTES = 1024 * 1024;       // the most the publish script sends per file (and Raku fetches)
export const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

const DID = /^did:(?:plc:[a-z2-7]{24}|web:[a-zA-Z0-9.:%-]{1,200})$/;
const HANDLE = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/i;
const NSID = /^[a-zA-Z][a-zA-Z0-9-]{0,62}(?:\.[a-zA-Z0-9-]{1,63}){2,}$/;
const RKEY = /^[A-Za-z0-9._:~-]{1,512}$/;
const CID = /^b[a-z2-7]{20,120}$/;
const CODEC = /^[A-Za-z0-9.+-]{1,64}$/;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const str = (s, n) => {
  if (typeof s !== 'string') return '';
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** An https address to link to, or null (never javascript:, data: or http:). */
export function safeLink(u) {
  if (typeof u !== 'string' || u.length > 2000) return null;
  try { const x = new URL(u.trim()); return x.protocol === 'https:' && x.hostname.includes('.') && !x.username && !x.password ? x.href : null; } catch { return null; }
}
/** The host name shown beside a link ("www.redrocksonline.com" → "redrocksonline.com"). */
export const hostOf = (href) => { try { return new URL(href).hostname.replace(/^www\./, ''); } catch { return ''; } };

/** A recording date written out: "2022-05-03" → "May 3, 2022"; "2022-05" → "May 2022"; "2022" → "2022". */
export function longDate(d) {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(typeof d === 'string' ? d.trim() : '');
  if (!m) return '';
  const month = m[2] ? MONTHS[Number(m[2]) - 1] : null;
  if (m[2] && !month) return m[1];
  if (m[3]) return `${month} ${Number(m[3])}, ${m[1]}`;
  if (m[2]) return `${month} ${m[1]}`;
  return m[1];
}

/** A time: 80 → "1:20"; 3852 → "1:04:12" (whole seconds, rounded down). */
export function formatTime(s) {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const t = Math.floor(s + 1e-6), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
}
/** A size: "35.6 MB", "2.8 MB", "440 KB". */
export function formatSize(n) {
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 1048576) return `${Math.round(n / 1024)} KB`;
  const mb = n / 1048576;
  return mb >= 100 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}

const blobOf = (b, max = Infinity) => {
  const cid = b && typeof b === 'object' && b.ref && typeof b.ref.$link === 'string' ? b.ref.$link : null;
  if (!cid || !CID.test(cid)) return null;
  const size = Number(b.size);
  if (!(Number.isFinite(size) && size > 0) || size > max) return null;
  return { cid, size };
};

// Streamplace's license values (place.stream.metadata.contentRights), as people write them.
const LICENSES = Object.freeze({ 'all-rights-reserved': 'All rights reserved', cc0_1__0: 'CC0 1.0', 'cc-by_4__0': 'CC BY 4.0', 'cc-by-sa_4__0': 'CC BY-SA 4.0',
  'cc-by-nc_4__0': 'CC BY-NC 4.0', 'cc-by-nc-sa_4__0': 'CC BY-NC-SA 4.0', 'cc-by-nd_4__0': 'CC BY-ND 4.0', 'cc-by-nc-nd_4__0': 'CC BY-NC-ND 4.0' });
/** A license as people write it: one of Streamplace's values by name, anything else as given (shortened). */
export function licenseName(l) {
  if (typeof l !== 'string' || !l.trim()) return '';
  const m = /^place\.stream\.metadata\.contentRights#([a-z0-9_-]+)$/.exec(l.trim());
  return m && LICENSES[m[1]] ? LICENSES[m[1]] : str(l, 120);
}

/** The record's MUXL section, checked, or null when it isn't one this player can use. */
export function readMuxl(m) {
  if (!m || typeof m !== 'object') return null;
  const index = blobOf(m.index, 2_000_000), header = blobOf(m.header, 10_000_000);
  const flat = m.flat && typeof m.flat === 'object' && typeof m.flat.cid === 'string' && CID.test(m.flat.cid) && Number(m.flat.size) > 0
    ? { cid: m.flat.cid, size: Number(m.flat.size) } : null;
  if (!index || !header || !flat || !Array.isArray(m.tracks) || !m.tracks.length || m.tracks.length > 8) return null;
  const tracks = [];
  for (const t of m.tracks) {
    if (!t || (t.kind !== 'video' && t.kind !== 'audio') || typeof t.codec !== 'string' || !CODEC.test(t.codec)) return null;
    const init = blobOf(t.init, PIECE_MAX_BYTES);
    if (!init || !Array.isArray(t.segments) || !t.segments.length || t.segments.length > 10000) return null;
    const segments = t.segments.map((s) => blobOf(s, PIECE_MAX_BYTES));
    if (segments.some((s) => !s)) return null;
    tracks.push({ kind: t.kind, codec: t.codec, init, segments });
  }
  const n = tracks[0].segments.length;
  if (tracks.some((t) => t.segments.length !== n)) return null;
  if (!tracks.some((t) => t.kind === 'audio')) return null;
  return { index, header, flat, tracks, gops: n };
}

/**
 * What to show for a payload:
 *   { kind: 'video', uri, did, rkey, by, title, artist, where, line, oneLine, duration, width, height, credits: [[role, name]…],
 *     links: [{ label, href, host }…], poster: { cid } | null, format, muxl | null, bytes, audioBytes }
 *   { kind: 'notvideo', collection }   collection: the record's kind, or null when it can't be read
 * muxl is null for a format this player doesn't know (or a MUXL section it can't use): format says which.
 */
export function readVideo(payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  if (!KINDS.includes(p.collection) || !p.value || typeof p.value !== 'object') {
    return { kind: 'notvideo', collection: typeof p.collection === 'string' && NSID.test(p.collection) ? p.collection : null };
  }
  const v = p.value;
  const did = typeof p.did === 'string' && DID.test(p.did) ? p.did : null;
  const rkey = typeof p.rkey === 'string' && RKEY.test(p.rkey) ? p.rkey : '';
  const by = typeof p.handle === 'string' && HANDLE.test(p.handle) ? `@${p.handle}` : did;
  const title = str(v.title, 300) || rkey || 'Untitled';
  const artist = str(v.artist, 200);
  const rec = v.recording && typeof v.recording === 'object' ? v.recording : {};
  const venue = str(rec.venue, 200), place = str(rec.place, 200), when = longDate(rec.date);
  // the length: durationMs (whole milliseconds, as Streamplace's place.stream.video), in seconds here
  const duration = Number.isInteger(v.durationMs) && v.durationMs > 0 ? v.durationMs / 1000 : 0;
  const where = [venue && place ? `${venue}, ${place}` : venue || place, when].filter(Boolean).join(' · ');
  // The card's second line (as the song posts): Waxahatchee · Red Rocks Amphitheatre, Morrison, CO · May 3, 2022 · 1:20
  const line = [artist, venue && place ? `${venue}, ${place}` : venue || place, when, duration ? formatTime(duration) : ''].filter(Boolean).join(' · ');
  // Where one line is needed: "Waxahatchee – Fruits of My Labor (live at Red Rocks Amphitheatre, May 3, 2022)"
  const live = [venue, when].filter(Boolean).join(', ');
  const oneLine = `${artist ? `${artist} – ` : ''}${title}${live ? ` (live at ${live})` : ''}`;

  const credits = [];
  const row = (k, x) => { if (k && x) credits.push([k, x]); };
  row('By', artist);
  if (Array.isArray(v.credits)) for (const c of v.credits.slice(0, 12)) if (c && typeof c === 'object') row(str(c.role, 64), str(c.name, 256));
  row('Where', venue && place ? `${venue}, ${place}` : venue || place);
  row('When', when);
  row('Recorded on', str(rec.source, 300));
  row('Part of', str(v.album, 256));
  const rights = v.contentRights && typeof v.contentRights === 'object' ? v.contentRights : {};
  row('Credit', str(rights.creditLine, 256));
  row('License', licenseName(rights.license));
  row('Copyright', [str(rights.copyrightNotice, 256), Number.isInteger(rights.copyrightYear) ? String(rights.copyrightYear) : ''].filter(Boolean).join(' ') || str(rights.creator, 256) && `© ${str(rights.creator, 256)}`);
  // Who plays it (claude/muxl-renderer-update-notes.md, U3): true in any host, so it travels with Videos.
  row('Player', PLAYER_LINE);
  const links = [];
  if (Array.isArray(v.links)) for (const l of v.links.slice(0, 4)) {
    const href = l && safeLink(l.url), label = l && str(l.label, 64);
    if (href && label) links.push({ label, href, host: hostOf(href) });
  }
  const format = typeof v.format === 'string' ? str(v.format, 32) : '';
  const muxl = format === 'muxl' ? readMuxl(v.muxl) : null;
  const poster = blobOf(v.poster, PIECE_MAX_BYTES);
  const sum = (xs) => xs.reduce((n, x) => n + x.size, 0);
  const bytes = muxl ? muxl.tracks.reduce((n, t) => n + t.init.size + sum(t.segments), 0) : 0;
  const audio = muxl ? muxl.tracks.filter((t) => t.kind === 'audio') : [];
  const audioBytes = audio.reduce((n, t) => n + t.init.size + sum(t.segments), 0);
  const w = Number.isInteger(v.width) && v.width > 0 && v.width <= 8192 ? v.width : 0;
  const h = Number.isInteger(v.height) && v.height > 0 && v.height <= 8192 ? v.height : 0;
  return {
    kind: 'video', uri: typeof p.uri === 'string' ? p.uri : '', did, rkey, by, title, artist, where, line, oneLine, duration,
    width: w, height: h, credits, links, poster: poster ? { cid: poster.cid } : null, format, muxl, bytes, audioBytes,
    host: readHostName(p.host),
  };
}

/**
 * index.json (fetched as the record's muxl.index blob), checked against the record: the same pieces in the same order
 * (the record is what the host checks addresses against). Returns { duration, starts: [s…], ends: [s…], tracks: [{ kind,
 * mime }] } (the times come from the video track, else the first), or throws with a plain reason.
 */
export function checkIndex(index, muxl) {
  if (!index || typeof index !== 'object' || index.muxl !== 1 || !Array.isArray(index.tracks)) throw new Error("index.json isn't MUXL's");
  if (index.gops !== muxl.gops || index.tracks.length !== muxl.tracks.length) throw new Error("index.json doesn't list the record's pieces");
  const tracks = [];
  for (let i = 0; i < muxl.tracks.length; i++) {
    const a = index.tracks[i], b = muxl.tracks[i];
    if (!a || a.kind !== b.kind || !a.init || a.init.cid !== b.init.cid || !Array.isArray(a.segments) || a.segments.length !== b.segments.length) throw new Error("index.json doesn't list the record's pieces");
    for (let g = 0; g < b.segments.length; g++) {
      const s = a.segments[g];
      if (!s || s.cid !== b.segments[g].cid || !Number.isFinite(s.start) || !(s.duration > 0)) throw new Error(`index.json's piece ${g + 1} isn't the record's`);
    }
    const mime = typeof a.mime === 'string' && /^(video|audio)\/mp4; codecs="[A-Za-z0-9.+-]+"$/.test(a.mime) ? a.mime : `${b.kind}/mp4; codecs="${b.codec}"`;
    tracks.push({ kind: b.kind, mime, segments: a.segments.map((s) => ({ start: s.start, duration: s.duration })) });
  }
  const clock = tracks.find((t) => t.kind === 'video') || tracks[0];
  const starts = clock.segments.map((s) => s.start);
  const ends = clock.segments.map((s) => s.start + s.duration);
  const duration = Math.max(...tracks.map((t) => t.segments.at(-1).start + t.segments.at(-1).duration));
  return { duration, starts, ends, tracks };
}

/** Which second a time falls in (the last piece starting at or before it). */
export function pieceAt(starts, t) {
  let g = 0;
  for (let i = 0; i < starts.length; i++) if (starts[i] <= t + 1e-3) g = i;
  return g;
}

/** The seconds to have in hand at second g: g and the next `ahead`, within the video. */
export function wanted(g, n, ahead) {
  const out = [];
  for (let i = g; i <= Math.min(n - 1, g + ahead); i++) out.push(i);
  return out;
}

/** The track indexes a mode plays: watch, every track; listen, the audio only. */
export function tracksFor(mode, muxl) {
  return muxl.tracks.map((t, i) => (mode === 'listen' && t.kind !== 'audio' ? -1 : i)).filter((i) => i >= 0);
}

/** The host's own name, as it gives it ({ name }: at most 64 characters, no control characters or angle brackets), or null. */
export function readHostName(h) {
  const n = h && typeof h === 'object' && typeof h.name === 'string' ? h.name.trim() : '';
  return n && n.length <= 64 && !/[\u0000-\u001f\u007f<>]/.test(n) ? n : null;
}
/** Who checked or fetched, in Clips' words: the host's own name, or (without one) this. RH13. */
export const HOST_FALLBACK = 'the page showing this video';
const atStart = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Why a file couldn't be had, from the host's error word ({host}: the host's name, or HOST_FALLBACK; see pieceErrorText). */
export const PIECE_ERRORS = Object.freeze({
  'not-allowed': "{Host} won't fetch this video's files for this tile.",
  'too-many': 'This tab has fetched as many files as it may. Reload it to watch again.',
  'too-big': 'A piece of this video is larger than {host} fetches.',
  changed: "A file on the server doesn't match the video's record.",
  'not-found': "{Host} couldn't fetch the video from its account's server.",
  'no-answer': 'No answer from the page showing this tile.',
  mismatch: "A piece didn't match its address, so it isn't played.",
  'cant-play': "This browser can't play this video's pieces.",
});

/** The words for an error word, with the host's name (or HOST_FALLBACK) in place; unknown words read as not-found. */
export function pieceErrorText(word, host = null) {
  const t = PIECE_ERRORS[word] || PIECE_ERRORS['not-found'];
  const who = host || HOST_FALLBACK;
  return t.replace('{Host}', host ? who : atStart(who)).replace('{host}', who);
}

/** An answer to a piece request: { cid, kind: 'bytes', bytes } or { cid, kind: 'error', error }, or null when it isn't one for `from`. */
export function readPieceAnswer(payload, from) {
  if (!payload || typeof payload !== 'object' || typeof payload.gotPiece !== 'string' || payload.from !== from) return null;
  const cid = payload.gotPiece;
  if (typeof payload.error === 'string') return { cid, kind: 'error', error: PIECE_ERRORS[payload.error] ? payload.error : 'not-found' };
  const b = payload.bytes;
  const ok = b && (b instanceof ArrayBuffer || (typeof b === 'object' && typeof b.byteLength === 'number'));
  if (!ok || b.byteLength > PIECE_MAX_BYTES * 10) return { cid, kind: 'error', error: 'not-found' };
  return { cid, kind: 'bytes', bytes: b, source: readSource(payload.source) };
}

// ---- where pieces came from (Round B of mixed sources, claude/muxl-mixed-sources-notes.md, MX13 to MX16) ----
// A host on renderer-host 0.4.0 names each piece's source: { name, kind } with kind 'pds' (the record's own account
// server) or 'other' (another server holding copies, e.g. muxl-pieces-lab.fly.dev). Clips draws a thin line above each
// second, picture left and sound right, grey for the PDS and violet for another source, only once a video's pieces have
// come from more than one place; and a "Sources" box in Credits with each source's name and how many pieces it sent.
// A host that names no source (renderer-host 0.2.0, the blog) gets neither, as before.
export const SOURCE_KINDS = Object.freeze(['pds', 'other']);

/** A piece answer's source: { name, kind } (plain text, at most 120 characters), or null when absent or unusable. */
export function readSource(src) {
  if (!src || typeof src !== 'object' || !SOURCE_KINDS.includes(src.kind) || typeof src.name !== 'string') return null;
  const name = src.name.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return name && name.length <= 120 ? { name, kind: src.kind } : null;
}
const sourceKey = (s) => `${s.kind} ${s.name}`;

/** The sources seen in a video's one-second pieces (per second, per track index: a source or nothing):
 *  [{ name, kind, count }…], the other sources first, then by count. */
export function sourceCounts(bySecond) {
  const m = new Map();
  for (const sec of bySecond) for (const s of sec || []) if (s) {
    const k = sourceKey(s);
    const had = m.get(k) || { name: s.name, kind: s.kind, count: 0 };
    had.count += 1;
    m.set(k, had);
  }
  return [...m.values()].sort((a, b) => (a.kind === b.kind ? b.count - a.count : a.kind === 'other' ? -1 : 1));
}

/** Whether the line shows: pieces have come from more than one place (MX13). */
export const sourcesMixed = (bySecond) => sourceCounts(bySecond).length > 1;

/** A second's two halves (MX15): [left, right] = [picture's kind, sound's kind] ('pds', 'other' or ''). `tracks`: the
 *  record's tracks ({ kind: 'video' | 'audio' }); a track neither picture nor sound marks no half. */
export function sourceHalves(sec, tracks) {
  const half = (want) => { const i = tracks.findIndex((t) => t.kind === want); return i >= 0 && sec && sec[i] ? sec[i].kind : ''; };
  return [half('video'), half('audio')];
}

/** The words of Credits' Sources box (owner, Dec 4): a heading line, a row per source, and the line under them.
 *  `done`: every piece the current mode plays has come in (else ", so far"); `host`: the host's name (RH13). */
export function sourcesWords(bySecond, done, host = null) {
  const who = host || HOST_FALLBACK;
  return {
    head: `where each second\u2019s pieces came from${done ? '' : ', so far'}`,
    rows: sourceCounts(bySecond).map((s) => ({ kind: s.kind, text: `${s.name}, ${s.count} ${s.count === 1 ? 'piece' : 'pieces'}` })),
    line: `The line above each second shows it: picture on the left, sound on the right. ${who.charAt(0).toUpperCase()}${who.slice(1)} checked every piece against its address as it arrived, whichever place sent it.`,
  };
}

/** An answer to the poster's picture request: { ok, type, bytes } or { ok: false }, or null when it isn't ours. */
export function readPicture(payload, asked) {
  if (!payload || typeof payload !== 'object' || !asked || payload.gotPicture !== asked.cid || payload.from !== asked.from) return null;
  if (typeof payload.error === 'string' || !PICTURE_TYPES.includes(payload.type) || !payload.bytes) return { ok: false };
  return { ok: true, type: payload.type, bytes: payload.bytes };
}

/** The first look: the one chosen before, else Original. */
export const firstLook = (remembered) => (LOOKS.some((l) => l.id === remembered) ? remembered : 'original');

/** The size line under the bar before play: "35.6 MB to watch · 2.9 MB to listen · fetched a second at a time". */
export function sizeLine(view) {
  if (!view.muxl) return '';
  return `${formatSize(view.bytes)} to watch · ${formatSize(view.audioBytes)} to listen · fetched a second at a time`;
}

// ---- opened alone: no host, or a host that sends no record (as Tracks' R3c-10) ----
// Raku's link for an address: the address percent-encoded, opened as its own tab (Tracks' rakuLink; step 3, Nov 28: a
// plain target="_blank" link gets through Raku's containment, the viewer, the gallery and appmosphe.re).
export function rakuLink(uri) { return `https://raku.lexicographer.space/#t=${encodeURIComponent(uri)}&a=0`; }
// The two videos to try (claude/muxl-renderer-update-notes.md, U4), with their size lines as Videos' own reads in Raku.
export const TRY_VIDEOS = Object.freeze([
  Object.freeze({ title: 'Fruits of My Labor', line: 'Waxahatchee, live at Red Rocks, 2022',
    uri: 'at://pyxorium.com/cafe.thunderbird.video.track/3n3dr2mezr2oa', about: '1:20 · 34.4 MB to watch · 2.8 MB to listen' }),
  Object.freeze({ title: 'One More Short Song', line: 'the Otis Taylor Band, live at Dazzle, Denver, 2017',
    uri: 'at://pyxorium.com/cafe.thunderbird.video.track/3n3falxkk4kp4', about: '4:37 · 71.8 MB to watch · 9.9 MB to listen' }),
]);
export const RENDERERS_POST = 'https://thunderbird.cafe/blog/renderer-tiles';
// The Player row in Credits (U3, option A, owner Nov 28): who plays the video, worded true in any host.
export const PLAYER_LINE = 'Clips, a player tile chosen by the app showing this video';
// The alone page's small print (claude/clips-rename-plan.md, T4): MUXL's spec, and the squirrel, a video tile that brings its
// own player (Raku runs it as it is, without Clips), opened in Raku as Try one's are.
export const MUXL_SPEC = 'https://dasl.ing/muxl.html';
export const SQUIRREL = 'at://thunderbird.cafe/ing.dasl.masl/3n3aakxwtwswp';

// ---- signatures (S2PA; claude/s2pa-video-plan.md, S8 to S11, S23) ----
// A host that checks each piece's S2PA signature (Raku since step 4) sends, after the piece itself, a second message:
//   { pieceSigned: "<blob cid>", from: "at://…", signed: { by: "<signer's DID>", handle, key } }   (the signature checks,
//     by a key listed in the signer's DID document when the record was made; key: that entry's name, e.g. "s2pa")
//   { pieceSigned, from, signed: { error } }   error: unsigned (no signature), broken (it doesn't check), not-listed (the
//     key wasn't listed then), not-checked (the host couldn't read the DID's history: no mark either way)
// A host that doesn't check sends nothing, and Clips shows no marks (as for an unsigned video).
export const SIGN_ERRORS = Object.freeze(['unsigned', 'broken', 'not-listed', 'not-checked']);
const SIGNER = /^did:(plc|key|web):[a-zA-Z0-9._:%-]{1,200}$/;

/** The host's word on a piece's signature: { cid, ok: true, by, handle, key } or { cid, ok: false, error }; null when it isn't ours. */
export function readSignedAnswer(payload, from) {
  if (!payload || typeof payload !== 'object' || typeof payload.pieceSigned !== 'string' || payload.from !== from) return null;
  const s = payload.signed, cid = payload.pieceSigned;
  if (!s || typeof s !== 'object') return null;
  if (typeof s.error === 'string') return { cid, ok: false, error: SIGN_ERRORS.includes(s.error) ? s.error : 'broken' };
  if (typeof s.by !== 'string' || !SIGNER.test(s.by)) return null;
  return { cid, ok: true, by: s.by, handle: typeof s.handle === 'string' && HANDLE.test(s.handle) ? s.handle : null,
    key: typeof s.key === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(s.key) ? s.key : null };
}

/** A second's mark from its pieces' answers so far (one per track asked): 'no' when any isn't signed (S9), 'yes' when
 *  every piece fetched for it is (`fetched`: how many came in), else '' (not yet known, or the host couldn't check). */
export function secondMark(answers, fetched) {
  const got = answers.filter(Boolean);
  if (got.some((a) => !a.ok && a.error !== 'not-checked')) return 'no';
  const yes = got.filter((a) => a.ok).length;
  return yes > 0 && yes >= fetched ? 'yes' : '';
}

/** "second 12", "seconds 12 and 40", "seconds 3, 12 and 40", "seconds 3, 12, 40, 41, 44 and 6 more" (from 0-based seconds). */
export function secondsList(gs) {
  const n = gs.map((g) => g + 1);
  if (n.length === 1) return `second ${n[0]}`;
  if (n.length <= 5) return `seconds ${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
  return `seconds ${n.slice(0, 5).join(', ')} and ${n.length - 5} more`;
}

/** Do this piece's answer show that the video is signed at all? A good signature, or one that's there but doesn't check
 *  (broken, not-listed); not "unsigned" or "not-checked" (an unsigned video, or a host that couldn't check, shows nothing). */
export const showsSignature = (a) => Boolean(a && (a.ok || a.error === 'broken' || a.error === 'not-listed'));

/** The Credits box's words (S23, owner Nov 30) from the marks ('yes', 'no' or '' per second) and the first good answer
 *  (null when no second's signature checked: then the box says so). */
export function signedWords(marks, signer, host = null) {
  const total = marks.length;
  const yes = marks.filter((m) => m === 'yes').length;
  const bad = marks.flatMap((m, g) => (m === 'no' ? [g] : []));
  const done = yes + bad.length >= total;
  const count = !bad.length && done ? `all ${total} seconds checked`
    : `${yes} of ${total} seconds checked${done ? '' : ' so far'}${bad.length ? `; ${secondsList(bad)} not signed` : ''}`;
  if (!signer) {
    return { title: 'Signatures that don\u2019t check', count: `none of ${total} seconds checked${done ? '' : ' so far'}${bad.length ? `; ${secondsList(bad)} not signed` : ''}`,
      lines: ['Its seconds carry S2PA signatures, but none matched a key its signer listed in a DID document when this video was published. It still plays; who vouches for it is unknown.'], some: true };
  }
  const name = signer.handle || signer.by;
  const who = host || HOST_FALLBACK;   // RH13: the host's own name, e.g. "Raku" or "thunderbird.cafe"
  const lines = [signer.key
    ? `Each second carries its own S2PA signature, checked by ${who} as it arrives, against a key ${name} listed in its DID document (as #${signer.key}) when this video was published. It shows the account vouches for these bytes; the rest of the credits are its own words.`
    : `Each second carries its own S2PA signature, checked by ${who} as it arrives, by a key that is itself the signer's name (${name}): no account's DID document lists it. The rest of the credits are the record's own words.`];
  if (bad.length) lines.push('A second that isn’t signed still plays: its address was checked like any other; only who vouches for it is missing.');
  return { title: `Signed by ${name}`, count, lines, some: bad.length > 0 };
}
