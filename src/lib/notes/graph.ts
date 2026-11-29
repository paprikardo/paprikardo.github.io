// Graph view: notes as cards on an infinite canvas, arrows between them, groups as frames.
// Mouse: drag background to pan, ctrl/⌘ + wheel or pinch to zoom, drag a card to move it,
// drag a card's dot onto another card to connect, double-click background for a new note.
// Touch: one finger pans/moves, two fingers zoom.
import type { Board } from "./model";
import { imagesIn, plain } from "./md";

type Opts = {
  /** The notes, arrows and groups of the board on screen (arrays may be filtered copies). */
  board: () => Board;
  addEdge: (from: string, to: string) => void;
  removeEdge: (id: string) => void;
  /** While a note is dragged: is the pointer over something outside the canvas (a board tab)? */
  dragOver?: (id: string, cx: number, cy: number) => void;
  /** Dropped outside the canvas; return true if it was handled (e.g. moved to another board). */
  drop?: (id: string, cx: number, cy: number) => boolean;
  imageUrl: (path: string) => Promise<string>;
  open: (id: string, newWindow?: boolean) => void;
  changed: () => void;
  create: (x: number, y: number, group?: string) => void;
  editGroup: (gid: string) => void;
};
type Box = { x: number; y: number; w: number; h: number };
type Pt = { x: number; y: number };

export const NODE_W = 200;
const PAD = 22, PAD_TOP = 40, NS = "http://www.w3.org/2000/svg";

const div = (cls: string) => { const d = document.createElement("div"); d.className = cls; return d; };
const svgEl = (tag: string, attrs: Record<string, string | number>) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const center = (r: Box): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const inside = (p: Pt, r: Box) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
/** Point where the ray from the centre of r towards `to` leaves r (plus a gap). */
function clip(r: Box, to: Pt, gap = 0): Pt {
  const c = center(r), dx = to.x - c.x, dy = to.y - c.y;
  if (!dx && !dy) return c;
  const t = Math.min(dx ? (r.w / 2 + gap) / Math.abs(dx) : Infinity, dy ? (r.h / 2 + gap) / Math.abs(dy) : Infinity);
  return { x: c.x + dx * t, y: c.y + dy * t };
}

export function createGraph(el: HTMLElement, o: Opts) {
  const world = div("gworld");
  const groupsLayer = div("glayer"), nodesLayer = div("glayer");
  const svg = svgEl("svg", { class: "gedges" }) as SVGSVGElement;
  const arrow = (id: string) =>
    `<marker id="${id}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 1L9 5L0 9z"/></marker>`;
  svg.innerHTML = `<defs>${arrow("garrow")}${arrow("garrow-sel")}</defs><g class="gedge-layer"></g>`;
  const edgeLayer = svg.querySelector(".gedge-layer")!;
  const temp = svgEl("line", { class: "gtemp" });
  const del = document.createElement("button");
  del.className = "gdel"; del.type = "button"; del.textContent = "×"; del.title = "Delete arrow"; del.hidden = true;
  world.append(groupsLayer, svg, nodesLayer, del);

  const hint = div("ghint");
  hint.textContent = "Double-click anywhere or press “+ Note” to add a note";
  const zoom = div("gzoom");
  const zbtn = (label: string, title: string, fn: () => void) => {
    const b = document.createElement("button"); b.type = "button"; b.className = "btn"; b.textContent = label; b.title = title;
    b.addEventListener("click", fn); zoom.append(b);
  };
  el.append(world, hint, zoom);

  let tx = 0, ty = 0, k = 1, lastW = 800, lastH = 600, fitted = false;
  let selected: string | null = null, dropTarget: string | null = null;
  let tempLine: [Pt, Pt] | null = null;
  const nodes = new Map<string, HTMLElement>();

  const note = (id: string) => o.board().notes.find((n) => n.id === id);
  const rectOf = (id: string): Box | null => {
    const n = note(id), d = nodes.get(id);
    return n && d ? { x: n.x, y: n.y, w: d.offsetWidth, h: d.offsetHeight } : null;
  };

  function apply() {
    world.style.transform = `translate(${tx}px,${ty}px) scale(${k})`;
    el.style.backgroundSize = `${24 * k}px ${24 * k}px`;
    el.style.backgroundPosition = `${tx}px ${ty}px`;
  }

  function render() {
    const b = o.board();
    nodesLayer.replaceChildren(); nodes.clear();
    for (const n of b.notes) {
      const d = div("gnode");
      d.dataset.id = n.id;
      d.style.left = `${n.x}px`; d.style.top = `${n.y}px`;
      if (n.color !== undefined) d.dataset.color = String(n.color);
      const thumb = imagesIn(n.text)[0];
      if (thumb) {
        const img = new Image(); img.alt = ""; img.draggable = false;
        img.addEventListener("load", layout);
        o.imageUrl(thumb).then((u) => (img.src = u), () => img.remove());
        d.append(img);
      }
      const t = document.createElement("b");
      t.textContent = n.title || "Untitled";
      if (!n.title) t.className = "muted";
      d.append(t);
      const snippet = plain(n.text);
      if (snippet) { const p = document.createElement("p"); p.textContent = snippet; d.append(p); }
      const port = div("gport"); port.title = "Drag onto another note to draw an arrow";
      d.append(port);
      nodesLayer.append(d); nodes.set(n.id, d);
    }
    el.classList.toggle("empty", b.notes.length === 0);
    layout();
  }

  /** Each group's frame: the frame the user set, grown to fit all of its notes
   *  (so dragging a note out of the frame stretches it instead of leaving the group). */
  function groupBoxes() {
    const b = o.board(), boxes = new Map<string, Box>();
    for (const g of b.groups) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      if (g.w > 0 && g.h > 0) { x0 = g.x; y0 = g.y; x1 = g.x + g.w; y1 = g.y + g.h; }
      for (const m of b.notes) {
        if (m.group !== g.id) continue;
        const r = rectOf(m.id); if (!r) continue;
        x0 = Math.min(x0, r.x - PAD); y0 = Math.min(y0, r.y - PAD_TOP);
        x1 = Math.max(x1, r.x + r.w + PAD); y1 = Math.max(y1, r.y + r.h + PAD);
      }
      if (x0 < Infinity) boxes.set(g.id, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }
    return boxes;
  }
  /** Store the frame as currently shown (before moving/resizing it). */
  function freeze(gid: string) {
    const g = o.board().groups.find((x) => x.id === gid), bx = groupBoxes().get(gid);
    if (g && bx) Object.assign(g, { x: Math.round(bx.x), y: Math.round(bx.y), w: Math.round(bx.w), h: Math.round(bx.h) });
    return g;
  }

  function layout() {
    const b = o.board();
    // groups, biggest first so smaller (nested) frames stay clickable
    const boxes = groupBoxes();
    groupsLayer.replaceChildren();
    const order = b.groups.filter((g) => boxes.has(g.id))
      .sort((p, q) => boxes.get(q.id)!.w * boxes.get(q.id)!.h - boxes.get(p.id)!.w * boxes.get(p.id)!.h);
    for (const g of order) {
      const bx = boxes.get(g.id)!;
      const d = div("ggroup" + (g.id === dropTarget ? " drop" : ""));
      d.dataset.gid = g.id; d.dataset.color = String(g.color);
      Object.assign(d.style, { left: `${bx.x}px`, top: `${bx.y}px`, width: `${bx.w}px`, height: `${bx.h}px` });
      const l = div("glabel"); l.textContent = g.name; l.title = "Click to rename, recolour or delete";
      const rs = div("gresize"); rs.title = "Drag to resize";
      d.append(l, rs); groupsLayer.append(d);
    }
    // edges
    edgeLayer.replaceChildren();
    let sx0 = Infinity, sy0 = Infinity, sx1 = -Infinity, sy1 = -Infinity;
    const grow = (p: Pt) => { sx0 = Math.min(sx0, p.x); sy0 = Math.min(sy0, p.y); sx1 = Math.max(sx1, p.x); sy1 = Math.max(sy1, p.y); };
    let selMid: Pt | null = null;
    for (const e of b.edges) {
      const A = rectOf(e.from), B = rectOf(e.to); if (!A || !B) continue;
      const p = clip(A, center(B)), q = clip(B, center(A), 3);
      const sel = e.id === selected;
      const g = svgEl("g", { "data-edge": e.id, class: sel ? "sel" : "" });
      const line = { x1: p.x, y1: p.y, x2: q.x, y2: q.y };
      g.append(svgEl("line", { ...line, class: "hit" }), svgEl("line", { ...line, class: "vis", "marker-end": `url(#${sel ? "garrow-sel" : "garrow"})` }));
      edgeLayer.append(g); grow(p); grow(q);
      if (sel) selMid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    }
    if (tempLine) {
      for (const [a, v] of Object.entries({ x1: tempLine[0].x, y1: tempLine[0].y, x2: tempLine[1].x, y2: tempLine[1].y })) temp.setAttribute(a, String(v));
      edgeLayer.append(temp); grow(tempLine[0]); grow(tempLine[1]);
    }
    // Size the SVG to its content so clicks on arrows are hit-tested everywhere.
    if (sx0 < Infinity) {
      const m = 20, w = sx1 - sx0 + 2 * m, h = sy1 - sy0 + 2 * m;
      Object.assign(svg.style, { left: `${sx0 - m}px`, top: `${sy0 - m}px` });
      svg.setAttribute("width", String(w)); svg.setAttribute("height", String(h));
      svg.setAttribute("viewBox", `${sx0 - m} ${sy0 - m} ${w} ${h}`);
    }
    del.hidden = !selMid;
    if (selMid) Object.assign(del.style, { left: `${selMid.x}px`, top: `${selMid.y}px` });
    if (selected && !selMid) selected = null;
  }

  // ---------- viewport ----------
  const local = (cx: number, cy: number) => { const r = el.getBoundingClientRect(); return { x: cx - r.left, y: cy - r.top }; };
  const toWorld = (cx: number, cy: number) => { const l = local(cx, cy); return { x: (l.x - tx) / k, y: (l.y - ty) / k }; };
  function zoomAt(l: Pt, f: number) {
    const nk = clamp(k * f, 0.15, 2.5), wx = (l.x - tx) / k, wy = (l.y - ty) / k;
    k = nk; tx = l.x - wx * k; ty = l.y - wy * k; apply();
  }
  function fit() {
    const W = el.clientWidth, H = el.clientHeight; if (!W) return;
    const b = o.board();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (r: Box) => { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); };
    for (const n of b.notes) { const r = rectOf(n.id); if (r) add(r); }
    for (const bx of groupBoxes().values()) add(bx);
    if (x0 === Infinity) { k = 1; tx = W / 2 - NODE_W / 2; ty = H / 3; apply(); return; }
    k = clamp(Math.min(W / (x1 - x0 + 80), H / (y1 - y0 + 80)), 0.2, 1);
    tx = W / 2 - ((x0 + x1) / 2) * k; ty = H / 2 - ((y0 + y1) / 2) * k;
    apply();
  }
  zbtn("−", "Zoom out", () => zoomAt({ x: el.clientWidth / 2, y: el.clientHeight / 2 }, 1 / 1.25));
  zbtn("+", "Zoom in", () => zoomAt({ x: el.clientWidth / 2, y: el.clientHeight / 2 }, 1.25));
  zbtn("Fit", "Show all notes", fit);

  el.addEventListener("wheel", (e) => {
    e.preventDefault();
    const f = e.deltaMode === 1 ? 16 : 1;
    if (e.ctrlKey || e.metaKey) zoomAt(local(e.clientX, e.clientY), Math.exp(-e.deltaY * f * 0.01));
    else { tx -= e.deltaX * f; ty -= e.deltaY * f; apply(); }
  }, { passive: false });

  // ---------- pointer interactions ----------
  type Mode =
    | { kind: "pan"; sx: number; sy: number; tx0: number; ty0: number }
    | { kind: "node"; id: string; sx: number; sy: number; x0: number; y0: number; moved: boolean }
    | { kind: "group"; gid: string; sx: number; sy: number; gx: number; gy: number; orig: Map<string, Pt>; moved: boolean; label: boolean }
    | { kind: "resize"; gid: string; sx: number; sy: number; w0: number; h0: number; moved: boolean }
    | { kind: "connect"; from: string; over: HTMLElement | null }
    | { kind: "pinch"; d0: number; m0: Pt; k0: number; tx0: number; ty0: number };
  let mode: Mode | null = null;
  const pts = new Map<number, Pt>();

  function startPinch() {
    const [a, b] = [...pts.values()];
    if (mode?.kind === "node" || mode?.kind === "group" || mode?.kind === "resize") finishDrag(mode);
    if (mode?.kind === "connect") endConnect(null);
    mode = { kind: "pinch", d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, m0: local((a.x + b.x) / 2, (a.y + b.y) / 2), k0: k, tx0: tx, ty0: ty };
  }

  el.addEventListener("pointerdown", (e) => {
    const t = e.target as Element;
    if (e.button !== 0 || t.closest(".gdel, .gzoom")) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    el.setPointerCapture(e.pointerId);
    if (pts.size === 2) return startPinch();
    if (pts.size > 2) return;
    const node = t.closest<HTMLElement>(".gnode"), grp = t.closest<HTMLElement>(".ggroup"), edge = t.closest("[data-edge]");
    if (node && t.closest(".gport")) {
      mode = { kind: "connect", from: node.dataset.id!, over: null };
      el.classList.add("connecting");
      return;
    }
    if (node) {
      const n = note(node.dataset.id!)!;
      mode = { kind: "node", id: n.id, sx: e.clientX, sy: e.clientY, x0: n.x, y0: n.y, moved: false };
      return;
    }
    if (edge) { selected = edge.getAttribute("data-edge"); layout(); mode = null; return; }
    if (selected) { selected = null; layout(); }
    if (grp) {
      const gid = grp.dataset.gid!;
      const g = freeze(gid)!;
      if (t.closest(".gresize")) {
        mode = { kind: "resize", gid, sx: e.clientX, sy: e.clientY, w0: g.w, h0: g.h, moved: false };
        return;
      }
      const members = o.board().notes.filter((n) => n.group === gid);
      mode = { kind: "group", gid, sx: e.clientX, sy: e.clientY, gx: g.x, gy: g.y, label: !!t.closest(".glabel"),
        orig: new Map(members.map((n) => [n.id, { x: n.x, y: n.y }])), moved: false };
      return;
    }
    mode = { kind: "pan", sx: e.clientX, sy: e.clientY, tx0: tx, ty0: ty };
    el.classList.add("panning");
  });

  el.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const m = mode; if (!m) return;
    if (m.kind === "pinch") {
      if (pts.size < 2) return;
      const [a, b] = [...pts.values()];
      const mid = local((a.x + b.x) / 2, (a.y + b.y) / 2);
      const nk = clamp(m.k0 * (Math.hypot(a.x - b.x, a.y - b.y) / m.d0), 0.15, 2.5);
      const wx = (m.m0.x - m.tx0) / m.k0, wy = (m.m0.y - m.ty0) / m.k0;
      k = nk; tx = mid.x - wx * k; ty = mid.y - wy * k; apply();
      return;
    }
    if (m.kind === "pan") { tx = m.tx0 + e.clientX - m.sx; ty = m.ty0 + e.clientY - m.sy; apply(); return; }
    if (m.kind === "connect") {
      const r = rectOf(m.from); if (!r) return;
      const over = (document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>(".gnode") ?? null);
      const target = over && over.dataset.id !== m.from ? over : null;
      if (target !== m.over) { m.over?.classList.remove("target"); target?.classList.add("target"); m.over = target; }
      const tr = target ? rectOf(target.dataset.id!) : null;
      const w = tr ? center(tr) : toWorld(e.clientX, e.clientY);
      tempLine = [clip(r, w), tr ? clip(tr, center(r), 3) : w];
      layout();
      return;
    }
    const dx = (e.clientX - m.sx) / k, dy = (e.clientY - m.sy) / k;
    if (!m.moved && Math.hypot(e.clientX - m.sx, e.clientY - m.sy) < 5) return;
    m.moved = true;
    if (m.kind === "node") {
      const n = note(m.id); if (!n) return;
      nodes.get(m.id)?.classList.add("dragging");
      n.x = Math.round(m.x0 + dx); n.y = Math.round(m.y0 + dy);
      const d = nodes.get(m.id)!;
      d.style.left = `${n.x}px`; d.style.top = `${n.y}px`;
      dropTarget = groupAt(m.id);
      o.dragOver?.(m.id, e.clientX, e.clientY);
      layout();
    } else if (m.kind === "resize") {
      const g = o.board().groups.find((x) => x.id === m.gid); if (!g) return;
      g.w = Math.round(Math.max(160, m.w0 + dx)); g.h = Math.round(Math.max(90, m.h0 + dy));
      layout();
    } else {
      const g = o.board().groups.find((x) => x.id === m.gid);
      if (g) { g.x = Math.round(m.gx + dx); g.y = Math.round(m.gy + dy); }
      for (const [id, p] of m.orig) {
        const n = note(id); if (!n) continue;
        n.x = Math.round(p.x + dx); n.y = Math.round(p.y + dy);
        const d = nodes.get(id); if (d) { d.style.left = `${n.x}px`; d.style.top = `${n.y}px`; }
      }
      layout();
    }
  });

  /** Another group's frame the dragged note's centre is over (smallest wins). Its own frame
   *  doesn't count: it stretches to follow the note. */
  function groupAt(id: string) {
    const r = rectOf(id), n = note(id); if (!r || !n) return null;
    const c = center(r);
    let best: string | null = null, area = Infinity;
    for (const [gid, bx] of groupBoxes()) {
      if (gid !== n.group && inside(c, bx) && bx.w * bx.h < area) { best = gid; area = bx.w * bx.h; }
    }
    return best;
  }

  function finishDrag(m: Extract<Mode, { kind: "node" | "group" | "resize" }>) {
    if (m.kind === "node" && m.moved) {
      const n = note(m.id), target = groupAt(m.id);
      if (n && target) n.group = target; // dropping into a frame joins it; dragging out never leaves
      dropTarget = null;
      o.changed(); render();
    } else if (m.moved) o.changed();
  }

  function endConnect(e: PointerEvent | null) {
    const m = mode; if (m?.kind !== "connect") return;
    m.over?.classList.remove("target");
    el.classList.remove("connecting");
    tempLine = null;
    const to = m.over?.dataset.id;
    const b = o.board();
    if (e && to && !b.edges.some((x) => x.from === m.from && x.to === to)) {
      o.addEdge(m.from, to);
    }
    layout();
  }

  const up = (e: PointerEvent) => {
    if (!pts.delete(e.pointerId)) return;
    const m = mode;
    if (m?.kind === "pinch") { if (pts.size < 2) mode = null; return; }
    if (!m) return;
    if (m.kind === "connect") { endConnect(e.type === "pointerup" ? e : null); mode = null; return; }
    mode = null;
    el.classList.remove("panning");
    if (m.kind === "node") {
      nodes.get(m.id)?.classList.remove("dragging");
      if (!m.moved) { if (e.type === "pointerup") o.open(m.id, e.metaKey || e.ctrlKey); return; }
      const outside = !el.contains(document.elementFromPoint(e.clientX, e.clientY));
      if (e.type === "pointerup" && outside && o.drop?.(m.id, e.clientX, e.clientY)) { dropTarget = null; render(); return; }
    }
    if (m.kind === "group" && !m.moved && m.label && e.type === "pointerup") return o.editGroup(m.gid);
    if (m.kind === "node" || m.kind === "group" || m.kind === "resize") finishDrag(m);
  };
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);

  el.addEventListener("dblclick", (e) => {
    const t = e.target as Element;
    if (t.closest(".gnode, .gzoom, .gdel, .glabel, .gresize")) return;
    const grp = t.closest<HTMLElement>(".ggroup");
    const p = toWorld(e.clientX, e.clientY);
    o.create(p.x - NODE_W / 2, p.y - 24, grp?.dataset.gid);
  });

  const removeSelected = () => {
    if (!selected) return;
    const id = selected;
    selected = null; o.removeEdge(id); layout();
  };
  del.addEventListener("click", removeSelected);
  document.addEventListener("keydown", (e) => {
    if (!selected || el.offsetParent === null) return;
    if ((e.key === "Delete" || e.key === "Backspace") && !(e.target as Element).closest("input, textarea, dialog")) {
      e.preventDefault(); removeSelected();
    }
  });

  new ResizeObserver(() => { if (el.clientWidth) { lastW = el.clientWidth; lastH = el.clientHeight; } }).observe(el);

  return {
    render,
    fit,
    toWorld,
    getView: () => ({ tx, ty, k }),
    setView(v: { tx: number; ty: number; k: number } | null) {
      if (v) { ({ tx, ty, k } = v); apply(); fitted = true; } else fitted = false;
    },
    /** Call when the view becomes visible. */
    show() { render(); if (!fitted) { fit(); fitted = true; } },
    /** Pan so that a world point is in the middle of the view. */
    centerOn(p: Pt) { tx = lastW / 2 - p.x * k; ty = lastH / 2 - p.y * k; apply(); },
    /** Frames as currently drawn (for placing new things in free space). */
    boxes: () => [...groupBoxes().values(), ...o.board().notes.map((n) => rectOf(n.id)).filter((r): r is Box => !!r)],
    /** World coordinates of the middle of the visible area. */
    center: (): Pt => ({ x: (lastW / 2 - tx) / k, y: (lastH / 2 - ty) / k }),
  };
}
