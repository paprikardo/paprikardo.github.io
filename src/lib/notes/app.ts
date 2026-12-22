// The notes page: unlock, list + graph views, the note editor (overlay or its own tab via
// ?note=<id>), and saving/syncing. Every tab and device saves the whole board; concurrent
// changes are merged automatically (see merge() in model.ts).
import { github, compress, extOf, cleanCanvasName, Conflict, AuthError, type Backend } from "./storage";
import { normalizeCanvas, mergeCanvas, type CanvasDoc } from "./canvasModel";
import { createCanvasView, type CanvasView } from "./canvas";
import { emptyBoard, normalize, merge, uid, placeFree, nextColor, GROUP_COLORS, MAIN, type Board, type Note } from "./model";
import { createGraph, NODE_W } from "./graph";
import { imagesIn, plain } from "./md";
import { liveEditor, type LiveEditor } from "./live";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const AUTH = "notes-auth", DRAFT = "notes-draft", VIEW = "notes-view", CURRENT = "notes-board";
const store = {
  get(k: string) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } },
  set(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k: string) { try { localStorage.removeItem(k); } catch {} },
};
const clone = <T>(x: T): T => structuredClone(x);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const params = new URLSearchParams(location.search);
const single = params.get("note"); // this tab edits one note full-page

let backend: Backend | null = null;
let repoName = "";
let board: Board = emptyBoard();
let base: Board = emptyBoard(); // last version this tab and the server agreed on
let sha: string | null = null;
let rev = 0, savedRev = 0, saving = false, failed = false, uploads = 0, retries = 0, timer = 0;
let view: "list" | "graph" = "list";
let current: string = store.get(CURRENT) ?? MAIN; // board on screen, or "canvas:<name>"
const views = new Map<string, { tx: number; ty: number; k: number }>(); // graph viewport per board

/** The part of the file that is on the current board. */
function onScreen(): Board {
  const notes = board.notes.filter((n) => n.board === current);
  const ids = new Set(notes.map((n) => n.id));
  return {
    version: 2, boards: board.boards, notes,
    groups: board.groups.filter((g) => g.board === current),
    edges: board.edges.filter((e) => ids.has(e.from) && ids.has(e.to)),
  };
}
const channel = "BroadcastChannel" in window ? new BroadcastChannel("notes") : null;

// ---------- images (fetched once per tab, kept as object URLs) ----------
const urls = new Map<string, Promise<string>>();
function imageUrl(path: string) {
  let u = urls.get(path);
  if (!u) {
    u = backend!.getImage(path).then((b) => URL.createObjectURL(b));
    urls.set(path, u);
    u.catch(() => urls.delete(path));
  }
  return u;
}

const graph = createGraph($("graph"), {
  board: onScreen, imageUrl, changed,
  addEdge: (from, to) => { board.edges.push({ id: uid(), from, to }); changed(); },
  removeEdge: (id) => { board.edges = board.edges.filter((e) => e.id !== id); changed(); },
  dragOver: (_id, cx, cy) => highlightTab(tabAt(cx, cy)),
  drop: (id, cx, cy) => { highlightTab(null); const t = tabAt(cx, cy); return !!t && moveNote(id, t); },
  open: (id, newWindow) => (newWindow ? openWindow(id) : openEditor(id)),
  create: (x, y, group) => openEditor(newNote({ x, y, group }).id),
  editGroup,
});

// ---------- saving & syncing ----------
function status() {
  if (isCanvas(current)) return canvasStatus();
  const s = $("nstatus");
  s.textContent = uploads ? "Uploading…" : saving ? "Saving…" : failed ? "Offline · will retry"
    : rev !== savedRev ? "Unsaved" : "Saved";
  s.dataset.state = failed ? "bad" : "";
}
const writeDraft = () => store.set(DRAFT, { repo: repoName, sha, base, board });

function changed() {
  // Drop legacy groups that have neither a frame nor notes.
  board.groups = board.groups.filter((g) => g.w > 0 || board.notes.some((n) => n.group === g.id));
  rev++;
  writeDraft(); status();
  clearTimeout(timer);
  timer = window.setTimeout(save, 1200);
}

async function save(): Promise<void> {
  clearTimeout(timer);
  if (!backend || saving || rev === savedRev) return;
  saving = true; status();
  const at = rev, snap = clone(board);
  try {
    sha = await backend.save(snap, sha);
    base = snap; savedRev = at; failed = false; retries = 0;
    channel?.postMessage({ repo: repoName, sha, board: snap });
    if (rev === savedRev) store.del(DRAFT); else writeDraft();
  } catch (e) {
    if (e instanceof Conflict && retries < 5) {
      // Someone else saved in between: fetch their version, merge, and save again.
      retries++;
      try {
        const r = await backend.load();
        saving = false;
        absorb(normalize(r.board ?? {}), r.sha);
      } catch (e2) { failed = true; console.error(e2); }
    } else { failed = true; console.error(e); }
    if (failed) timer = window.setTimeout(save, 10_000);
  } finally {
    saving = false; status();
    if (!failed && rev !== savedRev) { clearTimeout(timer); timer = window.setTimeout(save, 500); }
  }
}

/** Take in a newer version from the server or another tab, merging with unsaved local changes. */
function absorb(remote: Board, rsha: string | null) {
  if (rsha === sha) return;
  if (rev === savedRev) board = remote;
  else { board = merge(base, board, remote); rev++; }
  base = clone(remote); sha = rsha;
  if (rev !== savedRev) { writeDraft(); clearTimeout(timer); timer = window.setTimeout(save, 500); }
  render(); syncEditor(); status();
}

async function refresh() {
  if (!backend || saving || uploads) return;
  try {
    const r = await backend.load();
    if (!saving) absorb(normalize(r.board ?? {}), r.sha);
  } catch {}
}
async function flush() {
  for (let i = 0; i < 40 && (rev !== savedRev || uploads || saving); i++) { await save(); await sleep(250); }
}

if (channel) channel.onmessage = (e) => {
  const m = e.data;
  if (m?.repo === repoName && !saving) absorb(normalize(m.board), m.sha);
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { save(); saveCanvas(); } else { refresh(); pullCanvas(); }
});
setInterval(() => { if (!document.hidden) { refresh(); refreshCanvasList(); } }, 60_000);
// Online, an open canvas checks for changes every few seconds (an agent or another device may be writing).
// In local mode the dev server tells us about every change at once instead.
setInterval(() => { if (!document.hidden && !backend?.watch) pullCanvas(); }, 4000);
addEventListener("beforeunload", (e) => {
  if (rev !== savedRev || uploads || cs.rev !== cs.savedRev) { save(); saveCanvas(); e.preventDefault(); }
});

// ---------- text canvases ----------
// A canvas is a file canvases/<name>.canvas (JSON Canvas). It is saved on its own, merged the same way as the board.
const CANVAS = "canvas:";
const CVIEW = "notes.canvasView.";
const isCanvas = (id: string) => id.startsWith(CANVAS);
let canvasNames: string[] = [];
let cv: CanvasView | null = null;
const cs = { name: "", base: null as CanvasDoc | null, sha: null as string | null, rev: 0, savedRev: 0, saving: false, failed: false, timer: 0, pullLater: false };

function canvasStatus() {
  const s = $("nstatus");
  s.textContent = cs.saving ? "Saving…" : cs.failed ? "Offline · will retry" : cs.rev !== cs.savedRev ? "Unsaved" : "Saved";
  s.dataset.state = cs.failed ? "bad" : "";
}
async function refreshCanvasList() {
  if (!backend) return;
  try {
    const names = (await backend.listCanvases()).sort((a, b) => a.localeCompare(b));
    if (names.join("\n") !== canvasNames.join("\n")) { canvasNames = names; if (!single) renderBoards(); }
  } catch {}
}
async function openCanvas(name: string) {
  if (!backend) return;
  cv ??= createCanvasView($("canvas"), {
    imageUrl, onChange: canvasChanged,
    onIdle: () => { if (cs.pullLater) { cs.pullLater = false; pullCanvas(); } },
    onView: (v) => { if (cs.name) store.set(CVIEW + cs.name, JSON.stringify(v)); }, // where you were, per canvas and device
  });
  cs.name = name; cs.rev = cs.savedRev = 0; cs.failed = false; cs.sha = null;
  try {
    const r = await backend.loadCanvas(name);
    if (cs.name !== name) return;
    if (!r) { flash(`The canvas “${name}” doesn't exist (any more).`); canvasNames = canvasNames.filter((n) => n !== name); return switchBoard(MAIN); }
    const doc = normalizeCanvas(r.doc);
    cs.base = clone(doc); cs.sha = r.sha;
    let at = null;
    try { at = JSON.parse(store.get(CVIEW + name) ?? "null"); } catch {}
    cv.load(doc, at);
  } catch (e) { cs.failed = true; flash(`Couldn't open the canvas: ${errText(e)}`); }
  canvasStatus();
}
function canvasChanged() {
  cs.rev++; canvasStatus();
  clearTimeout(cs.timer); cs.timer = window.setTimeout(saveCanvas, backend?.watch ? 250 : 800);
}
async function saveCanvas(): Promise<void> {
  clearTimeout(cs.timer);
  if (!backend || !cv || cs.saving || cs.rev === cs.savedRev || !cs.name) return;
  cs.saving = true; canvasStatus();
  const at = cs.rev, name = cs.name, snap = clone(cv.doc());
  try {
    const nsha = await backend.saveCanvas(name, snap, cs.sha);
    if (name === cs.name) { cs.sha = nsha; cs.base = snap; cs.savedRev = at; }
    cs.failed = false;
  } catch (e) {
    cs.saving = false;
    if (e instanceof Conflict) await pullCanvas(true); // someone else wrote it: merge, then save again
    else { cs.failed = true; console.error(e); cs.timer = window.setTimeout(saveCanvas, 10_000); }
  } finally {
    cs.saving = false; canvasStatus();
    if (!cs.failed && cs.rev !== cs.savedRev) { clearTimeout(cs.timer); cs.timer = window.setTimeout(saveCanvas, 250); }
  }
}
/** Take in the newest version of the open canvas, merged with what has not been saved yet. */
async function pullCanvas(force = false) {
  if (!backend || !cv || !isCanvas(current) || !cs.name || (cs.saving && !force)) return;
  if (cv.busy()) { cs.pullLater = true; return; } // never pull the floor out from under a drag
  const name = cs.name;
  try {
    const r = await backend.loadCanvas(name);
    if (!r || name !== cs.name || r.sha === cs.sha || (cs.saving && !force)) return;
    if (cv.busy()) { cs.pullLater = true; return; }
    const remote = normalizeCanvas(r.doc);
    const dirty = cs.rev !== cs.savedRev;
    cv.update(dirty && cs.base ? mergeCanvas(cs.base, cv.doc(), remote) : remote);
    cs.base = clone(remote); cs.sha = r.sha;
    if (dirty) { clearTimeout(cs.timer); cs.timer = window.setTimeout(saveCanvas, 150); }
  } catch {}
}
async function flushCanvas() {
  for (let i = 0; i < 40 && (cs.rev !== cs.savedRev || cs.saving); i++) { await saveCanvas(); await sleep(150); }
}
async function newCanvas() {
  const name = cleanCanvasName(prompt("Name of the new canvas")?.trim() ?? "");
  if (!name || !backend) return;
  if (!canvasNames.includes(name)) {
    try { await backend.saveCanvas(name, { nodes: [], edges: [] }, null); }
    catch (e) { if (!(e instanceof Conflict)) return flash(`Couldn't create the canvas: ${errText(e)}`); }
    canvasNames = [...canvasNames, name].sort((a, b) => a.localeCompare(b));
  }
  switchBoard(CANVAS + name);
}

// ---------- notes & groups ----------
function newNote(opts: { x?: number; y?: number; group?: string } = {}) {
  let { x, y } = opts;
  if (x === undefined || y === undefined) { const c = graph.center(); x = c.x - NODE_W / 2; y = c.y - 40; }
  const now = new Date().toISOString();
  const n: Note = { id: uid(), title: "", text: "", images: [], ...placeFree(board, x, y), board: current, group: opts.group, created: now, updated: now };
  board.notes.push(n);
  changed(); render();
  return n;
}

function removeNote(id: string) {
  const n = board.notes.find((x) => x.id === id); if (!n) return;
  board.notes = board.notes.filter((x) => x.id !== id);
  board.edges = board.edges.filter((e) => e.from !== id && e.to !== id);
  for (const p of new Set([...n.images, ...imagesIn(n.text)])) backend?.remove(p).catch(() => {});
  changed();
}

function openWindow(id: string) {
  save();
  window.open(`/notes/?note=${encodeURIComponent(id)}`, "_blank");
}

function swatches(el: HTMLElement, value: number | undefined, allowNone: boolean, pick: (c: number | undefined) => void) {
  const draw = (v: number | undefined) => {
    const opts: (number | undefined)[] = [...(allowNone ? [undefined] : []), ...Array(GROUP_COLORS).keys()];
    el.replaceChildren(...opts.map((c) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "swatch" + (c === undefined ? " none" : "");
      if (c !== undefined) b.dataset.color = String(c);
      b.title = c === undefined ? "No colour" : `Colour ${c + 1}`;
      b.setAttribute("aria-pressed", String(c === v));
      b.addEventListener("click", () => { pick(c); draw(c); });
      return b;
    }));
  };
  draw(value);
}

function newGroup(name: string, at: { x: number; y: number }, w = 480, h = 300) {
  const g = { id: uid(), board: current, name, color: nextColor(board), x: Math.round(at.x), y: Math.round(at.y), w, h };
  board.groups.push(g);
  return g;
}
$("new-group").addEventListener("click", () => {
  const name = prompt("Name of the new group")?.trim(); if (!name) return;
  const c = graph.center();
  let at = { x: c.x - 240, y: c.y - 150 };
  // If that spot is taken, put the frame to the right of everything and scroll there.
  const taken = graph.boxes();
  const hit = (b: { x: number; y: number; w: number; h: number }) => b.x < at.x + 480 && at.x < b.x + b.w && b.y < at.y + 300 && at.y < b.y + b.h;
  if (taken.some(hit)) at = { x: Math.max(...taken.map((b) => b.x + b.w)) + 60, y: Math.min(...taken.map((b) => b.y)) };
  newGroup(name, at);
  changed(); render();
  graph.centerOn({ x: at.x + 240, y: at.y + 150 });
});

const ge = $("group-ed") as HTMLDialogElement, geName = $("ge-name") as HTMLInputElement;
let curGroup: string | null = null;
function editGroup(gid: string) {
  const g = board.groups.find((x) => x.id === gid); if (!g) return;
  curGroup = gid; geName.value = g.name;
  swatches($("ge-colors"), g.color, false, (c) => {
    const gg = board.groups.find((x) => x.id === gid);
    if (gg) { gg.color = c ?? 0; changed(); render(); }
  });
  ge.showModal();
}
geName.addEventListener("input", () => {
  const g = board.groups.find((x) => x.id === curGroup);
  if (g && geName.value.trim()) { g.name = geName.value.trim(); changed(); }
});
$("ge-delete").addEventListener("click", () => {
  if (!curGroup || !confirm("Delete this group? Its notes stay where they are.")) return;
  const gid = curGroup;
  board.groups = board.groups.filter((g) => g.id !== gid);
  for (const n of board.notes) if (n.group === gid) n.group = undefined;
  curGroup = null; changed(); ge.close();
});
ge.addEventListener("close", () => { curGroup = null; render(); });
ge.addEventListener("click", (e) => { if (e.target === ge) ge.close(); });

// ---------- list view ----------
const fmt = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
function renderList() {
  const q = ($("search") as HTMLInputElement).value.trim().toLowerCase();
  const groups = new Map(board.groups.map((g) => [g.id, g]));
  const boardName = new Map(board.boards.map((b) => [b.id, b.name]));
  const list = board.notes
    .filter((n) => (q ? `${n.title}\n${n.text}`.toLowerCase().includes(q) : n.board === current)) // search looks in every board
    .sort((a, b) => b.updated.localeCompare(a.updated));
  $("cards").replaceChildren(...list.map((n) => {
    const c = document.createElement("a");
    c.className = "card ncard"; c.href = `/notes/?note=${encodeURIComponent(n.id)}`;
    c.draggable = true;
    c.addEventListener("dragstart", (e) => {
      e.dataTransfer?.setData(NOTE_MIME, n.id);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
      document.body.classList.add("notedrag");
    });
    c.addEventListener("dragend", () => { document.body.classList.remove("notedrag"); highlightTab(null); });
    if (n.color !== undefined) c.dataset.color = String(n.color);
    c.addEventListener("click", (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // let the browser open a new tab
      e.preventDefault(); openEditor(n.id);
    });
    const thumb = imagesIn(n.text)[0];
    if (thumb) {
      const img = new Image(); img.alt = ""; img.loading = "lazy";
      imageUrl(thumb).then((u) => (img.src = u), () => img.remove());
      c.append(img);
    }
    const body = document.createElement("span"); body.className = "body";
    const t = document.createElement("b"); t.textContent = n.title || "Untitled"; if (!n.title) t.className = "muted";
    body.append(t);
    const snippet = plain(n.text);
    if (snippet) { const p = document.createElement("p"); p.textContent = snippet; body.append(p); }
    const meta = document.createElement("span"); meta.className = "meta mono";
    meta.append(fmt(n.updated));
    if (q && n.board !== current) { const s = document.createElement("span"); s.textContent = `· ${boardName.get(n.board) ?? ""}`; meta.append(s); }
    const g = n.group ? groups.get(n.group) : undefined;
    if (g) { const s = document.createElement("span"); s.className = "gtag"; s.dataset.color = String(g.color); s.textContent = g.name; meta.append(s); }
    body.append(meta); c.append(body);
    return c;
  }));
  $("list-empty").hidden = list.length > 0 || !!q;
}

// ---------- boards ----------
const NOTE_MIME = "application/x-note-id";
const tabAt = (cx: number, cy: number) =>
  document.elementFromPoint(cx, cy)?.closest<HTMLElement>("[data-board]")?.dataset.board ?? null;
function highlightTab(id: string | null) {
  for (const t of document.querySelectorAll<HTMLElement>("[data-board]")) t.classList.toggle("drop", t.dataset.board === id && id !== current);
}
let flashTimer = 0;
function flash(msg: string) {
  const t = $("toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(flashTimer); flashTimer = window.setTimeout(() => (t.hidden = true), 2200);
}

function renderBoards() {
  if (isCanvas(current) ? !canvasNames.includes(current.slice(CANVAS.length)) : !board.boards.some((b) => b.id === current)) current = MAIN;
  const counts = new Map<string, number>();
  for (const n of board.notes) counts.set(n.board, (counts.get(n.board) ?? 0) + 1);
  const tabs = board.boards.map((b) => {
    const t = document.createElement("button");
    t.type = "button"; t.className = "btab"; t.dataset.board = b.id;
    t.setAttribute("aria-pressed", String(b.id === current));
    t.title = b.id === current ? "Click to rename or delete" : "Switch board — or drop a note here to move it";
    const name = document.createElement("span"); name.textContent = b.name;
    const count = document.createElement("span"); count.className = "bcount"; count.textContent = String(counts.get(b.id) ?? 0);
    t.append(name, count);
    t.addEventListener("click", () => (b.id === current ? editBoard(b.id) : switchBoard(b.id)));
    t.addEventListener("dragover", (e) => {
      if (!e.dataTransfer?.types.includes(NOTE_MIME)) return;
      e.preventDefault(); e.dataTransfer.dropEffect = "move"; highlightTab(b.id);
    });
    t.addEventListener("dragleave", () => highlightTab(null));
    t.addEventListener("drop", (e) => {
      const id = e.dataTransfer?.getData(NOTE_MIME); if (!id) return;
      e.preventDefault(); highlightTab(null); moveNote(id, b.id);
    });
    return t;
  });
  const add = document.createElement("button");
  add.type = "button"; add.className = "btab add"; add.textContent = "+ Board";
  add.addEventListener("click", () => {
    const name = prompt("Name of the new board")?.trim(); if (!name) return;
    const id = uid();
    board.boards.push({ id, name });
    changed(); switchBoard(id);
  });
  const ctabs = canvasNames.map((name) => {
    const t = document.createElement("button");
    const id = CANVAS + name;
    t.type = "button"; t.className = "btab ctab"; t.dataset.canvas = name;
    t.setAttribute("aria-pressed", String(id === current));
    t.title = id === current ? "Text canvas · click to delete" : "Text canvas";
    const icon = document.createElement("span"); icon.className = "cicon"; icon.textContent = "¶";
    const label = document.createElement("span"); label.textContent = name;
    t.append(icon, label);
    t.addEventListener("click", () => (id === current ? editCanvas(name) : switchBoard(id)));
    return t;
  });
  const addc = document.createElement("button");
  addc.type = "button"; addc.className = "btab add"; addc.textContent = "+ Canvas";
  addc.title = "A whiteboard of paragraphs with arrows between them";
  addc.addEventListener("click", newCanvas);
  $("boards").replaceChildren(...tabs, ...ctabs, add, addc);
}

function switchBoard(id: string) {
  if (isCanvas(current)) saveCanvas();
  else if (view === "graph") views.set(current, graph.getView());
  current = id; store.set(CURRENT, id);
  if (isCanvas(id)) { renderBoards(); applyMode(); openCanvas(id.slice(CANVAS.length)); return; }
  cs.name = "";
  graph.setView(views.get(id) ?? null);
  setView(view);
}

/** Show the canvas, or the list / graph of the current board. */
function applyMode() {
  const c = isCanvas(current);
  $("app").classList.toggle("cmode", c);
  $("canvas").hidden = !c;
  $("list").hidden = c || view !== "list"; $("graph").hidden = c || view !== "graph";
  $("search").hidden = c || view !== "list"; $("new-group").hidden = c || view !== "graph";
  status();
}
function editCanvas(name: string) {
  beName.value = name; beName.disabled = true;
  ($("be-delete") as HTMLButtonElement).hidden = false;
  ($("be-delete") as HTMLButtonElement).textContent = "Delete canvas";
  ($("be-hint") as HTMLElement).textContent = `Stored as canvases/${name}.canvas in the notes repository (JSON Canvas, readable by Obsidian).`;
  be.dataset.board = ""; be.dataset.canvas = name;
  be.showModal();
}

/** Move a note to another board: it leaves its group, arrows to notes left behind are removed. */
function moveNote(id: string, target: string): boolean {
  const n = board.notes.find((x) => x.id === id);
  const dest = board.boards.find((b) => b.id === target);
  if (!n || !dest || n.board === target) return false;
  const others = board.notes.filter((m) => m.board === target);
  const pos = others.length
    ? { x: Math.max(...others.map((m) => m.x)) + 240, y: Math.min(...others.map((m) => m.y)) }
    : { x: 0, y: 0 };
  n.board = target; n.group = undefined;
  Object.assign(n, placeFree(board, pos.x, pos.y));
  const where = new Map(board.notes.map((m) => [m.id, m.board]));
  board.edges = board.edges.filter((e) => where.get(e.from) === where.get(e.to));
  touch(n); render();
  if (curId === id) { fillGroups(); fillBoards(); }
  flash(`Moved “${n.title || "Untitled"}” to ${dest.name}`);
  return true;
}

const be = $("board-ed") as HTMLDialogElement, beName = $("be-name") as HTMLInputElement;
function editBoard(id: string) {
  const b = board.boards.find((x) => x.id === id); if (!b) return;
  beName.value = b.name; beName.disabled = false;
  ($("be-delete") as HTMLButtonElement).hidden = id === MAIN;
  ($("be-delete") as HTMLButtonElement).textContent = "Delete board";
  ($("be-hint") as HTMLElement).textContent = "Drag notes onto a board tab to move them there (or use “Board” in a note’s editor).";
  be.dataset.board = id; be.dataset.canvas = "";
  be.showModal();
}
beName.addEventListener("input", () => {
  const b = board.boards.find((x) => x.id === be.dataset.board);
  if (b && beName.value.trim()) { b.name = beName.value.trim(); changed(); renderBoards(); }
});
$("be-delete").addEventListener("click", async () => {
  const cname = be.dataset.canvas;
  if (cname) {
    if (!confirm(`Delete the canvas “${cname}”? It stays in the repository's history.`) || !backend) return;
    clearTimeout(cs.timer); cs.rev = cs.savedRev; cs.name = "";
    try { await backend.removeCanvas(cname); } catch (e) { return flash(`Couldn't delete: ${errText(e)}`); }
    canvasNames = canvasNames.filter((n) => n !== cname);
    be.close(); switchBoard(MAIN); return;
  }
  const id = be.dataset.board; if (!id || id === MAIN) return;
  const b = board.boards.find((x) => x.id === id)!;
  const notes = board.notes.filter((n) => n.board === id);
  if (!confirm(`Delete the board “${b.name}”?${notes.length ? ` Its ${notes.length} note(s) move to Main.` : ""}`)) return;
  for (const n of notes) { n.board = MAIN; n.group = undefined; }
  board.groups = board.groups.filter((g) => g.board !== id);
  board.boards = board.boards.filter((x) => x.id !== id);
  const where = new Map(board.notes.map((m) => [m.id, m.board]));
  board.edges = board.edges.filter((e) => where.get(e.from) === where.get(e.to));
  changed(); be.close(); switchBoard(MAIN);
});
be.addEventListener("click", (e) => { if (e.target === be) be.close(); });
$("search").addEventListener("input", renderList);

function render() {
  if (single) return;
  renderBoards(); applyMode();
  if (isCanvas(current)) return;
  if (view === "list") renderList(); else graph.render();
}

function setView(v: "list" | "graph") {
  view = v; store.set(VIEW, v);
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-view]")) b.setAttribute("aria-pressed", String(b.dataset.view === v));
  $("app").classList.toggle("gmode", v === "graph");
  renderBoards(); // before the graph measures itself (the tab row takes space)
  applyMode();
  if (isCanvas(current)) return;
  if (v === "graph") graph.show(); else renderList();
}
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-view]")) b.addEventListener("click", () => setView(b.dataset.view as "list" | "graph"));
$("new-note").addEventListener("click", () => openEditor(newNote().id));

// ---------- editor ----------
const ed = $("editor") as HTMLDialogElement;
const edTitle = $("ed-title") as HTMLTextAreaElement, edHost = $("ed-text");
const edGroup = $("ed-group") as HTMLSelectElement, edBoard = $("ed-board") as HTMLSelectElement;
let curId: string | null = null;
let editor: LiveEditor | null = null;
const cur = () => (curId ? board.notes.find((n) => n.id === curId) : undefined);
const touch = (n: Note) => { n.updated = new Date().toISOString(); changed(); };

function openEditor(id: string) {
  const n = board.notes.find((x) => x.id === id); if (!n) return;
  curId = id;
  edTitle.value = n.title;
  requestAnimationFrame(fitTitle);
  // A fresh editor per note, so undo never reaches into another note.
  editor?.view.destroy();
  editor = liveEditor(edHost, {
    imageUrl,
    placeholder: "Write here. Markdown works: # heading, **bold**, - list, - [ ] todo, $math$. Paste or drop images.",
    onChange: (text) => { const m = cur(); if (m) { m.text = text; touch(m); } },
  });
  editor.set(n.text);
  fillGroups(); fillBoards();
  swatches($("ed-colors"), n.color, true, (c) => { const m = cur(); if (m) { m.color = c; touch(m); } });
  if (single) { ed.show(); document.title = `${n.title || "Untitled"} · Notes`; } else ed.showModal();
  if (!n.title) edTitle.focus();
  else { editor.view.dispatch({ selection: { anchor: n.text.length } }); editor.focus(); } // at the end: carry on writing
}

/** The title wraps onto more lines instead of scrolling sideways. */
function fitTitle() { edTitle.style.height = "auto"; edTitle.style.height = `${edTitle.scrollHeight}px`; }

/** Show changes that arrived from elsewhere in the open editor. */
function syncEditor() {
  if (!curId) return;
  const n = cur();
  if (!n) { curId = null; if (ed.open) ed.close(); return; }
  const dirty = rev !== savedRev;
  const put = (el: HTMLTextAreaElement, v: string) => {
    if (el.value === v || (dirty && document.activeElement === el)) return;
    const s = el.selectionStart, e = el.selectionEnd;
    el.value = v;
    if (document.activeElement === el && s !== null && e !== null) el.setSelectionRange(Math.min(s, v.length), Math.min(e, v.length));
  };
  put(edTitle, n.title); fitTitle();
  if (editor && editor.text() !== n.text && !(dirty && editor.view.hasFocus)) editor.set(n.text);
  fillGroups(); fillBoards();
}

const opt = (v: string, label: string) => { const o = document.createElement("option"); o.value = v; o.textContent = label; return o; };
function fillGroups() {
  const n = cur();
  const groups = board.groups.filter((g) => g.board === (n?.board ?? current));
  edGroup.replaceChildren(opt("", "No group"), ...groups.map((g) => opt(g.id, g.name)), opt("__new", "New group…"));
  edGroup.value = n?.group ?? "";
}
function fillBoards() {
  edBoard.replaceChildren(...board.boards.map((b) => opt(b.id, `Board: ${b.name}`)));
  edBoard.value = cur()?.board ?? current;
}
edBoard.addEventListener("change", () => { if (curId) moveNote(curId, edBoard.value); });

edTitle.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && editor) { e.preventDefault(); editor.view.dispatch({ selection: { anchor: 0 } }); editor.focus(); }
});
edTitle.addEventListener("input", () => {
  const n = cur(); if (!n) return;
  n.title = edTitle.value.replace(/\n/g, " "); touch(n); fitTitle();
  if (single) document.title = `${n.title || "Untitled"} · Notes`;
});
edGroup.addEventListener("change", () => {
  const n = cur(); if (!n) return;
  let gid: string | undefined = edGroup.value || undefined;
  if (gid === "__new") {
    const name = prompt("Name of the new group")?.trim();
    if (!name) { fillGroups(); return; }
    gid = newGroup(name, { x: n.x - 24, y: n.y - 44 }, 280, 220).id; // frame around the note
    board.groups[board.groups.length - 1].board = n.board;
  } else if (gid) {
    // Move the note into its new group's frame (or below its lowest note) so the frame stays compact.
    const g = board.groups.find((x) => x.id === gid)!;
    const members = board.notes.filter((m) => m.group === gid && m !== n);
    if (members.length) {
      const low = members.reduce((a, b) => (b.y > a.y ? b : a));
      Object.assign(n, placeFree(board, low.x, low.y + 150));
    } else if (g.w > 0) Object.assign(n, placeFree(board, g.x + 24, g.y + 44));
  }
  n.group = gid;
  touch(n); fillGroups();
});
$("ed-window").addEventListener("click", () => { if (curId) { const id = curId; ed.close(); openWindow(id); } });
$("ed-delete").addEventListener("click", () => {
  const n = cur(); if (!n) return;
  const empty = !n.title && !n.text;
  if (!empty && !confirm("Delete this note?")) return;
  removeNote(n.id); curId = null; ed.close();
});
ed.addEventListener("close", () => {
  if (ed.open) return; // the close event arrives late: another note is already open again
  // Drop notes that were opened and left empty.
  const n = cur();
  if (n && !n.title.trim() && !n.text.trim() && !uploads) removeNote(n.id);
  curId = null;
  editor?.view.destroy(); editor = null;
  if (single) leave(); else render();
});
ed.addEventListener("click", (e) => { if (e.target === ed && !single) ed.close(); });

/** Leave the full-tab editor: save first, then close the tab (or go to the notes overview). */
async function leave() {
  $("nstatus").textContent = "Saving…";
  await flush();
  if (window.opener && !window.opener.closed) window.close();
  location.href = "/notes/";
}
$("back").addEventListener("click", (e) => { e.preventDefault(); if (ed.open) ed.close(); else leave(); });

// ---------- images: paste, drop or pick → uploaded, inserted as markdown ----------
function insertRef(noteId: string, ref: string) {
  const n = board.notes.find((x) => x.id === noteId); if (!n) return;
  if (curId === noteId && editor) {
    editor.insertBlock(ref); // the editor reports the new text through onChange
    return;
  } else n.text = (n.text.trimEnd() ? `${n.text.trimEnd()}\n\n` : "") + ref;
  touch(n);
}

async function addImages(noteId: string, files: File[]) {
  for (const f of files) {
    if (!backend || !board.notes.some((n) => n.id === noteId)) break;
    uploads++; status();
    let path = "";
    try {
      const blob = await compress(f);
      path = `images/${noteId}-${uid()}.${extOf(blob.type)}`;
      urls.set(path, Promise.resolve(URL.createObjectURL(blob)));
      insertRef(noteId, `![](${path})`);
      await backend.putImage(path, blob);
      const n = board.notes.find((x) => x.id === noteId);
      if (!n) { backend.remove(path).catch(() => {}); continue; }
      n.images.push(path); touch(n);
    } catch (e) {
      alert(`Couldn't upload the image: ${errText(e)}`);
      const n = board.notes.find((x) => x.id === noteId);
      if (n && path) {
        n.text = n.text.replace(`![](${path})`, "");
        if (curId === noteId) editor?.set(n.text);
        touch(n);
      }
    } finally {
      uploads--; status();
    }
  }
  if (!ed.open) render();
}
($("ed-file") as HTMLInputElement).addEventListener("change", (e) => {
  const input = e.target as HTMLInputElement;
  if (curId && input.files) addImages(curId, [...input.files]);
  input.value = "";
});

const imageFiles = (list?: FileList | null) => [...(list ?? [])].filter((f) => f.type.startsWith("image/"));
function imageNote(files: File[], at?: { x: number; y: number }) {
  if (curId) return addImages(curId, files);
  const n = newNote(at ?? {});
  openEditor(n.id);
  addImages(n.id, files);
}
/** Images on a canvas: into the paragraph they're dropped on (or the one being edited), else a new paragraph there. */
async function canvasImages(files: File[], at?: { clientX: number; clientY: number }) {
  for (const f of files) {
    if (!backend || !cv) break;
    uploads++; status();
    let ref = "";
    try {
      const blob = await compress(f);
      const path = `images/canvas-${uid()}.${extOf(blob.type)}`;
      ref = `![](${path})`;
      urls.set(path, Promise.resolve(URL.createObjectURL(blob)));
      cv.insert(ref, at);
      await backend.putImage(path, blob);
    } catch (e) {
      alert(`Couldn't upload the image: ${errText(e)}`);
      if (ref) cv.remove(ref);
    } finally {
      uploads--; status();
    }
  }
}
addEventListener("paste", (e) => {
  if ($("app").hidden) return;
  const files = imageFiles(e.clipboardData?.files);
  if (!files.length) return;
  e.preventDefault();
  if (isCanvas(current) && !curId) canvasImages(files); else imageNote(files);
});
const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
addEventListener("dragover", (e) => { if (hasFiles(e) && !$("app").hidden) { e.preventDefault(); document.body.classList.add("filedrag"); } });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("filedrag"); });
addEventListener("drop", (e) => {
  document.body.classList.remove("filedrag");
  if (!hasFiles(e) || $("app").hidden) return;
  e.preventDefault();
  const files = imageFiles(e.dataTransfer?.files);
  if (!files.length) return;
  if (isCanvas(current) && !curId) return void canvasImages(files, { clientX: e.clientX, clientY: e.clientY });
  const overGraph = view === "graph" && !curId && $("graph").contains(document.elementFromPoint(e.clientX, e.clientY));
  const p = overGraph ? graph.toWorld(e.clientX, e.clientY) : null;
  imageNote(files, p ? { x: p.x - NODE_W / 2, y: p.y - 40 } : undefined);
});

// ---------- start ----------
async function start(be: Backend, repo: string) {
  const r = await be.load();
  backend = be; repoName = repo;
  const remote = normalize(r.board ?? {});
  board = remote; base = clone(remote); sha = r.sha;
  const d = store.get(DRAFT);
  if (d?.repo === repo && d.board) {
    // Unsaved changes from a previous visit: replay them on top of the current version.
    const local = normalize(d.board);
    board = d.sha === sha ? local : merge(d.base ? normalize(d.base) : remote, local, remote);
    rev++;
  }
  if (!r.board || (r.board as { version?: number }).version !== 2) rev++; // create / upgrade board.json
  canvasNames = (await be.listCanvases().catch(() => [] as string[])).sort((a, b) => a.localeCompare(b));
  be.watch?.((path) => {
    if (path === "board.json") refresh();
    else if (path.startsWith("canvases/")) {
      refreshCanvasList();
      if (isCanvas(current) && path === `canvases/${cs.name}.canvas`) pullCanvas();
    }
  });
  if (be.sync) {
    const b = $("sync-btn") as HTMLButtonElement;
    b.hidden = false; $("lock-btn").hidden = true;
    b.addEventListener("click", async () => {
      b.disabled = true; b.textContent = "Syncing…";
      try { await flush(); await flushCanvas(); const out = await be.sync!(); flash(out.trim().split("\n").pop() || "Synced"); }
      catch (e) { alert(`Sync failed:\n${errText(e)}`); }
      finally { b.disabled = false; b.textContent = "Sync with GitHub"; refresh(); refreshCanvasList(); pullCanvas(); }
    });
  }
  $("lock").hidden = true; $("app").hidden = false;
  if (single) {
    $("app").classList.add("single");
    ed.classList.add("page");
    if (!board.notes.some((n) => n.id === single)) { alert("This note doesn't exist (any more)."); location.href = "/notes/"; return; }
    openEditor(single);
  } else {
    setView(store.get(VIEW) === "graph" ? "graph" : "list");
    if (isCanvas(current)) openCanvas(current.slice(CANVAS.length));
  }
  status();
  if (rev !== savedRev) save();
}

function showLock(msg = "") { $("lock").hidden = false; $("app").hidden = true; $("lock-err").textContent = msg; }

$("lock-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target as HTMLFormElement;
  const repo = (f.elements.namedItem("repo") as HTMLInputElement).value.trim();
  const token = (f.elements.namedItem("token") as HTMLInputElement).value.trim();
  $("lock-err").textContent = "Checking…";
  try { await start(github(repo, token), repo); store.set(AUTH, { repo, token }); }
  catch (err) { $("lock-err").textContent = errText(err); }
});
$("lock-btn").addEventListener("click", () => {
  if ((rev !== savedRev || uploads) && !confirm("Some changes are not saved yet. Lock anyway?")) return;
  store.del(AUTH); store.del(DRAFT); location.href = "/notes/";
});

(async () => {
  if (import.meta.env.DEV && params.has("local")) {
    const { local } = await import("./local");
    return start(local(), "local").catch((err) => showLock(`Local mode: ${errText(err)}`));
  }
  if (import.meta.env.DEV && params.has("demo")) {
    if (params.get("view")) store.set(VIEW, params.get("view"));
    const { demo } = await import("./demo");
    return start(demo(), "demo");
  }
  const a = store.get(AUTH);
  if (!a?.token) return showLock();
  try { await start(github(a.repo, a.token), a.repo); }
  catch (err) { showLock(errText(err)); if (err instanceof AuthError) store.del(AUTH); }
})();
