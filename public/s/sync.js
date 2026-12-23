// Sync with a private GitHub repository, so the phone and the laptop show the same progress.
//
// Layout of the repository:
//   exercises/<id>.json, attempts/<id>.json   scores, notes, pitch curves (small)
//   thumbs/<id>.jpg                            attempt thumbnails
//   refs/<exercise id>-<added>.<ext>           reference tracks
//   audio/<id>.aac (or .wav)                   compressed audio of starred ("kept") attempts only
// Videos never leave the device.
//
// Each device remembers the blob sha of every JSON file at its last sync ("base"). A file that
// changed only here is uploaded, one that changed only on GitHub is downloaded, and one that
// changed on both sides goes to the newer edit. Everything is written in one commit.

import * as db from './db.js';

const API = 'https://api.github.com';
const CFG_KEY = 'singing-sync';
const NOTES_KEY = 'notes-auth'; // the notes page on this site stores its token here
const AUTHOR = { name: 'paprikardo', email: '68874508+paprikardo@users.noreply.github.com' };
const MAX_REF = 50e6;
export const DEFAULT_REPO = 'paprikardo/singing';

const readLS = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
export const config = () => readLS(CFG_KEY);
export const notesToken = () => readLS(NOTES_KEY)?.token || null;
export function setConfig(cfg) {
  try { if (cfg) localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); else localStorage.removeItem(CFG_KEY); } catch { /* ignore */ }
}

/* ---------- GitHub ---------- */

class SyncError extends Error {
  constructor(msg, status) { super(msg); this.status = status; }
}

async function gh(cfg, path, opts = {}) {
  let r;
  try {
    r = await fetch(`${API}/repos/${cfg.repo}${path}`, {
      method: opts.method || 'GET',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
        ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new SyncError('No connection to GitHub.', 0);
  }
  if (r.ok) return r.status === 204 ? null : r.json();
  if (r.status === 401) throw new SyncError('GitHub refused the token. It may have expired; paste a new one.', 401);
  if (r.status === 403 || r.status === 404) throw new SyncError(`This token can't write to ${cfg.repo}. On GitHub, edit the token: add the repository and allow Contents read and write.`, r.status);
  throw new SyncError(`GitHub answered ${r.status}.`, r.status);
}

const enc = new TextEncoder();
async function blobSha(bytes) {
  const head = enc.encode(`blob ${bytes.length}\0`);
  const all = new Uint8Array(head.length + bytes.length);
  all.set(head); all.set(bytes, head.length);
  const h = new Uint8Array(await crypto.subtle.digest('SHA-1', all));
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(b64) {
  const s = atob(b64.replace(/\s/g, ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const getBlob = async (cfg, sha) => fromBase64((await gh(cfg, `/git/blobs/${sha}`)).content);
const putBlob = async (cfg, bytes) => (await gh(cfg, '/git/blobs', { method: 'POST', body: { content: toBase64(bytes), encoding: 'base64' } })).sha;

/* ---------- records ---------- */

// Stable JSON (sorted keys), without what only matters on this device.
function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().filter((k) => k !== 'backedUpAt').map((k) => [k, canonical(v[k])]));
  return v;
}
const recBytes = (rec) => enc.encode(`${JSON.stringify(canonical(rec), null, 1)}\n`);
// Data from GitHub reaches the page, so ids must be plain and numbers must be numbers.
const ID = /^[\w-]{1,64}$/;
const num = (v) => (v == null ? v : Number.isFinite(Number(v)) ? Number(v) : null);
const cleanPitch = (p) => (p && typeof p === 'object'
  ? { ...p, hop: num(p.hop), midi: Array.isArray(p.midi) ? p.midi.map((v) => (v == null ? null : num(v))) : [] }
  : null);
function clean(rec, store) {
  if (!rec || typeof rec !== 'object' || !ID.test(rec.id)) return null;
  const r = { ...rec };
  for (const k of ['createdAt', 'updatedAt', 'score', 'duration', 'size', 'refOffset']) if (k in r) r[k] = num(r[k]);
  if (store === 'attempts') {
    if (!ID.test(r.exerciseId)) return null;
    r.pitch = cleanPitch(r.pitch);
    r.kept = !!r.kept;
  }
  if (r.ref) r.ref = { ...r.ref, addedAt: num(r.ref.addedAt), size: num(r.ref.size), pitch: cleanPitch(r.ref.pitch) };
  return r;
}
const stamp = (rec) => rec?.updatedAt || rec?.createdAt || 0;

// Keep this device's backup marks when taking a record from GitHub.
function adopt(remote, local) {
  const rec = { ...remote, backedUpAt: local?.backedUpAt ?? null };
  if (rec.ref) rec.ref = { ...rec.ref, backedUpAt: local?.ref?.backedUpAt ?? null };
  return rec;
}

const extOf = (mime, name) => {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name || '');
  if (m) return m[1].toLowerCase();
  return ({ 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/wav': 'wav', 'audio/ogg': 'ogg', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' })[mime] || 'bin';
};
const refPath = (ex) => `refs/${ex.id}-${ex.ref.addedAt || 0}.${extOf(ex.ref.mime, ex.ref.name)}`;
const AUDIO_MIME = { aac: 'audio/aac', wav: 'audio/wav' };

/* ---------- audio for kept attempts ---------- */

// AAC (about 0.35 MB a minute) where the browser can encode it, else 16 kHz WAV (about 1.9 MB a minute).
export async function compressAudio(blob) {
  const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const buf = await new Ctx(1, 1, 44100).decodeAudioData(await blob.arrayBuffer());
  const sr = buf.sampleRate;
  let mono = buf.getChannelData(0);
  if (buf.numberOfChannels > 1) {
    const r = buf.getChannelData(1), m = new Float32Array(mono.length);
    for (let i = 0; i < m.length; i++) m[i] = (mono[i] + r[i]) / 2;
    mono = m;
  }
  if (typeof window.AudioEncoder === 'function' && typeof window.AudioData === 'function') {
    const cfg = { codec: 'mp4a.40.2', sampleRate: sr, numberOfChannels: 1, bitrate: 48000, aac: { format: 'adts' } };
    const ok = await AudioEncoder.isConfigSupported(cfg).then((s) => s.supported, () => false);
    if (ok) {
      try {
        const parts = [];
        let failed = null;
        const e = new AudioEncoder({ output: (c) => { const b = new Uint8Array(c.byteLength); c.copyTo(b); parts.push(b); }, error: (err) => { failed = err; } });
        e.configure(cfg);
        for (let i = 0; i < mono.length; i += sr) {
          const part = mono.slice(i, i + sr);
          const d = new AudioData({ format: 'f32', sampleRate: sr, numberOfFrames: part.length, numberOfChannels: 1, timestamp: Math.round((i / sr) * 1e6), data: part });
          e.encode(d); d.close();
          if (e.encodeQueueSize > 20) await new Promise((r) => setTimeout(r, 0));
        }
        await e.flush(); e.close();
        if (!failed && parts.length) return { blob: new Blob(parts, { type: 'audio/aac' }), ext: 'aac' };
      } catch { /* fall back to WAV */ }
    }
  }
  const out = 16000, n = Math.floor((mono.length * out) / sr);
  const view = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o, s) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, out, true); view.setUint32(28, out * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); str(36, 'data'); view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const x = (i * sr) / out, j = Math.floor(x), f = x - j;
    const v = (mono[j] ?? 0) * (1 - f) + (mono[j + 1] ?? mono[j] ?? 0) * f;
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true);
  }
  return { blob: new Blob([view.buffer], { type: 'audio/wav' }), ext: 'wav' };
}

/* ---------- sync ---------- */

let running = null;
const encoded = new Map(); // attempt id → {ext, sha}: survives a retry, so audio isn't encoded twice

/** Sync once. Returns { changed } (true if this device's data changed). onStep(text) reports progress. */
export function sync(onStep = () => {}) {
  const cfg = config();
  if (!cfg?.token) return Promise.reject(new SyncError('Sync is off.', 0));
  if (!running) {
    running = (async () => {
      let changed = false;
      for (let round = 0; ; round++) {
        try {
          return { changed: (await once(cfg, onStep)) || changed };
        } catch (e) {
          if (e.changed) changed = true;
          if (e.status !== 422 || round >= 2) throw e; // 422: GitHub moved on meanwhile, so start over
        }
      }
    })().finally(() => { running = null; });
  }
  return running;
}
export const syncing = () => !!running;

async function once(cfg, onStep) {
  onStep('Checking GitHub…');
  const repo = await gh(cfg, '');
  const branch = repo.default_branch;
  const head = (await gh(cfg, `/git/ref/heads/${branch}`)).object.sha;
  const baseTree = (await gh(cfg, `/git/commits/${head}`)).tree.sha;
  const tree = await gh(cfg, `/git/trees/${baseTree}?recursive=1`);
  const remote = new Map(tree.tree.filter((t) => t.type === 'blob').map((t) => [t.path, t.sha]));
  const base = (await db.get('meta', 'syncBase')) || {};
  const newBase = {};
  const uploads = new Map(); // path → sha (blob already on GitHub)
  const deletes = new Set();
  let changed = false;

  // 1. Exercises and attempts.
  const local = new Map();
  for (const [store, dir] of [['exercises', 'exercises'], ['attempts', 'attempts']]) {
    for (const rec of await db.getAll(store)) {
      const bytes = recBytes(rec);
      local.set(`${dir}/${rec.id}.json`, { store, rec, bytes, sha: await blobSha(bytes) });
    }
  }
  const isRec = (p) => /^(exercises|attempts)\/[^/]+\.json$/.test(p);
  const paths = new Set([...local.keys(), ...[...remote.keys()].filter(isRec)]);
  const pull = async (path, sha, mine) => {
    const store = path.startsWith('exercises/') ? 'exercises' : 'attempts';
    let rec = null;
    try { rec = clean(JSON.parse(new TextDecoder().decode(await getBlob(cfg, sha))), store); } catch { /* not JSON */ }
    if (!rec || path !== `${store}/${rec.id}.json`) return true; // unusable file: leave it alone
    if (mine && stamp(mine.rec) > stamp(rec)) return false; // both changed: this device's edit is newer
    const cur = await db.get(store, rec.id);
    const next = adopt(rec, cur);
    // A replaced reference track: drop the old file here; the new one is downloaded below.
    if (store === 'exercises' && (cur?.ref?.addedAt ?? null) !== (next.ref?.addedAt ?? null)) await db.saveRef(next, null);
    else await db.put(store, next);
    newBase[path] = sha;
    changed = true;
    return true;
  };
  const hasNewAttempts = (path) => {
    const id = path.slice(10, -5);
    return [...local.values()].some((l) => l.store === 'attempts' && l.rec.exerciseId === id && !base[`attempts/${l.rec.id}.json`]);
  };
  let n = 0;
  for (const path of paths) {
    if (++n % 25 === 0) onStep(`Comparing… ${n} of ${paths.size}`);
    const L = local.get(path), R = remote.get(path) || null, B = base[path] || null;
    const Ls = L?.sha || null;
    if (Ls === R) { if (R) newBase[path] = R; continue; }
    if (R === B) { // only this device changed it
      if (L) uploads.set(path, null); else deletes.add(path);
      continue;
    }
    if (Ls === B) { // only GitHub changed it
      if (R) await pull(path, R, null);
      else if (path.startsWith('exercises/') && hasNewAttempts(path)) uploads.set(path, null); // keep it: it has attempts GitHub hasn't seen
      else { await removeLocal(path); changed = true; }
      continue;
    }
    // Changed on both sides. A deletion loses against an edit.
    if (!R) { uploads.set(path, null); continue; }
    if (!L) { await pull(path, R, null); continue; }
    if (!(await pull(path, R, L))) uploads.set(path, null);
  }
  for (const path of uploads.keys()) {
    const sha = await putBlob(cfg, local.get(path).bytes);
    uploads.set(path, sha);
    newBase[path] = sha;
  }

  // 2. What exists after merging decides which media belongs on GitHub.
  const exercises = await db.getAll('exercises');
  const attempts = await db.getAll('attempts');
  const want = new Set();

  onStep('Thumbnails…');
  for (const a of attempts) {
    const p = `thumbs/${a.id}.jpg`;
    want.add(p);
    const has = await db.has('thumbs', a.id);
    if (has && !remote.has(p)) uploads.set(p, await putBlob(cfg, new Uint8Array(await (await db.get('thumbs', a.id)).arrayBuffer())));
    else if (!has && remote.has(p)) await db.put('thumbs', new Blob([await getBlob(cfg, remote.get(p))], { type: 'image/jpeg' }), a.id);
  }

  for (const ex of exercises) {
    if (!ex.ref) continue;
    const p = refPath(ex);
    want.add(p);
    const has = await db.has('refs', ex.id);
    if (has && !remote.has(p)) {
      const b = await db.get('refs', ex.id);
      if (b.size > MAX_REF) { want.delete(p); continue; }
      onStep(`Reference track for ${ex.name}…`);
      uploads.set(p, await putBlob(cfg, new Uint8Array(await b.arrayBuffer())));
    } else if (!has && remote.has(p)) {
      onStep(`Reference track for ${ex.name}…`);
      await db.put('refs', new Blob([await getBlob(cfg, remote.get(p))], { type: ex.ref.mime || 'audio/mp4' }), ex.id);
    }
  }

  const kept = attempts.filter((a) => a.kept);
  for (const [i, a] of kept.entries()) {
    const there = [...remote.keys()].find((p) => p.startsWith(`audio/${a.id}.`));
    if (there) {
      want.add(there);
      if (!(await db.has('videos', a.id)) && !(await db.has('audio', a.id))) {
        onStep(`Audio ${i + 1} of ${kept.length}…`);
        const ext = there.split('.').pop();
        await db.put('audio', new Blob([await getBlob(cfg, remote.get(there))], { type: AUDIO_MIME[ext] || 'audio/aac' }), a.id);
        changed = true;
      }
      continue;
    }
    let done = encoded.get(a.id);
    if (!done) {
      const video = await db.get('videos', a.id);
      if (!video) continue;
      onStep(`Compressing audio ${i + 1} of ${kept.length}…`);
      try {
        const { blob, ext } = await compressAudio(video);
        done = { ext, sha: await putBlob(cfg, new Uint8Array(await blob.arrayBuffer())) };
        encoded.set(a.id, done);
      } catch (e) {
        if (e instanceof SyncError) throw e;
        continue; // undecodable recording: skip it, keep syncing the rest
      }
    }
    const p = `audio/${a.id}.${done.ext}`;
    want.add(p);
    uploads.set(p, done.sha);
  }

  // Media of deleted attempts, old reference tracks and un-starred audio leave GitHub.
  for (const p of remote.keys()) if (/^(thumbs|audio|refs)\//.test(p) && !want.has(p)) deletes.add(p);
  for (const p of deletes) if (!remote.has(p)) deletes.delete(p);

  // 3. One commit with everything.
  if (uploads.size || deletes.size) {
    onStep('Saving to GitHub…');
    const entries = [
      ...[...uploads].map(([path, sha]) => ({ path, mode: '100644', type: 'blob', sha })),
      ...[...deletes].map((path) => ({ path, mode: '100644', type: 'blob', sha: null })),
    ];
    const t = await gh(cfg, '/git/trees', { method: 'POST', body: { base_tree: baseTree, tree: entries } });
    const now = new Date().toISOString();
    const c = await gh(cfg, '/git/commits', { method: 'POST', body: { message: `Sync from ${deviceName()}`, tree: t.sha, parents: [head], author: { ...AUTHOR, date: now }, committer: { ...AUTHOR, date: now } } });
    try {
      await gh(cfg, `/git/refs/heads/${branch}`, { method: 'PATCH', body: { sha: c.sha, force: false } });
    } catch (e) {
      e.changed = changed;
      throw e;
    }
  }
  await db.put('meta', newBase, 'syncBase');
  await db.put('meta', Date.now(), 'syncAt');
  return changed;
}

async function removeLocal(path) {
  const id = path.split('/')[1].replace(/\.json$/, '');
  if (path.startsWith('attempts/')) await db.deleteAttempts([id]);
  else await db.deleteExercise(id, (await db.getAll('attempts')).filter((a) => a.exerciseId === id).map((a) => a.id));
}

function deviceName() {
  const ua = navigator.userAgent;
  return /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : 'browser';
}
