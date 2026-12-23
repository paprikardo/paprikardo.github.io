// The text canvas view: Markdown paragraphs placed freely, chapters as frames, arrows between paragraphs.
// It edits a CanvasDoc in place and calls onChange after every change made by hand. update() takes in a
// newer version (from an agent or another device) without disturbing what is being edited.
import { liveEditor, type LiveEditor } from "./live";
import type { CanvasDoc, CanvasNode, GroupNode, Side, TextNode } from "./canvasModel";

const NS = "http://www.w3.org/2000/svg";
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => (b % 36).toString(36)).join("") + Date.now().toString(36).slice(-2);
const DIR: Record<Side, [number, number]> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
type Pt = { x: number; y: number };
type Rect = { x: number; y: number; w: number; h: number };

export type Viewport = { x: number; y: number; k: number };
export type CanvasView = {
  /** Show a document; at the given viewport if there is one, else fitted. */
  load(doc: CanvasDoc, at?: Viewport | null): void;
  viewport(): Viewport;
  /** True while something is being dragged: take in outside changes only afterwards (onIdle says when). */
  busy(): boolean;
  /** Put Markdown (an image) into the paragraph under the pointer, or the one being edited; else into a new paragraph there. */
  insert(md: string, at?: { clientX: number; clientY: number }): void;
  /** Take Markdown out again (a failed upload). */
  remove(md: string): void;
  update(doc: CanvasDoc): void;
  doc(): CanvasDoc;
  destroy(): void;
};

export function createCanvasView(host: HTMLElement, opts: { onChange: () => void; onView?: (v: Viewport) => void; onIdle?: () => void; imageUrl: (p: string) => Promise<string> }): CanvasView {
  host.innerHTML = `<div class="tc-vp"><div class="tc-world"><div class="tc-groups"></div><svg class="tc-edges" aria-hidden="true"><defs>
    <marker id="tc-ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z"/></marker>
    <marker id="tc-ah-sel" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z"/></marker>
    </defs><g class="tc-eg"></g></svg><div class="tc-labels"></div><div class="tc-paras"></div><button class="tc-edel" hidden aria-label="Delete arrow" title="Delete arrow">×</button></div>
    <div class="tc-tools"><button class="btn" data-a="para" type="button">+ Paragraph</button><button class="btn" data-a="chapter" type="button">+ Chapter</button><button class="btn" data-a="fit" type="button">Fit</button></div>
    <div class="tc-zoom"><button class="btn" data-a="out" type="button" aria-label="Zoom out">−</button><button class="btn" data-a="in" type="button" aria-label="Zoom in">+</button></div>
    <p class="tc-hint">Double-click empty space to write a paragraph · drag the dot on its edge to another paragraph for an arrow</p></div>`;
  const q = <T extends Element>(s: string) => host.querySelector(s) as unknown as T;
  const vp = q<HTMLElement>(".tc-vp"), world = q<HTMLElement>(".tc-world"), gl = q<HTMLElement>(".tc-groups"), pl = q<HTMLElement>(".tc-paras");
  const labels = q<HTMLElement>(".tc-labels"), svg = q<SVGSVGElement>(".tc-edges"), eg = q<SVGGElement>(".tc-eg"), edel = q<HTMLButtonElement>(".tc-edel");

  let data: CanvasDoc = { nodes: [], edges: [] };
  let view = { x: 0, y: 0, k: 1 };
  let sel: { kind: "node" | "edge"; id: string } | null = null;
  const els = new Map<string, HTMLElement>(), eds = new Map<string, LiveEditor>();
  const changed = () => opts.onChange();

  const texts = () => data.nodes.filter((n): n is TextNode => n.type === "text");
  const groups = () => data.nodes.filter((n): n is GroupNode => n.type === "group");
  const node = (id: string) => data.nodes.find((n) => n.id === id);
  const hOf = (n: CanvasNode) => (n.type === "text" ? els.get(n.id)?.offsetHeight || n.height : n.height);
  const rect = (n: CanvasNode): Rect => ({ x: n.x, y: n.y, w: n.width, h: hOf(n) });
  const center = (n: CanvasNode): Pt => { const r = rect(n); return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; };
  const inside = (g: GroupNode, p: Pt) => p.x > g.x && p.x < g.x + g.width && p.y > g.y && p.y < g.y + g.height;
  const contains = (a: GroupNode, b: GroupNode) => b.x >= a.x && b.y >= a.y && b.x + b.width <= a.x + a.width && b.y + b.height <= a.y + a.height;
  const overlaps = (a: GroupNode, b: GroupNode, gap = 0) =>
    a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;
  const groupAt = (p: Pt) => groups().filter((g) => inside(g, p)).sort((a, b) => a.width * a.height - b.width * b.height)[0];

  // ---------- view ----------
  let viewTimer = 0;
  function apply() {
    clearTimeout(viewTimer);
    viewTimer = window.setTimeout(() => opts.onView?.({ ...view }), 300);
    world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`;
    const g = 24 * view.k;
    vp.style.backgroundSize = `${g}px ${g}px`;
    vp.style.backgroundPosition = `${view.x}px ${view.y}px`;
  }
  const toWorld = (cx: number, cy: number): Pt => { const r = vp.getBoundingClientRect(); return { x: (cx - r.left - view.x) / view.k, y: (cy - r.top - view.y) / view.k }; };
  function zoomAt(cx: number, cy: number, f: number) {
    const r = vp.getBoundingClientRect(), px = cx - r.left, py = cy - r.top, k = clamp(view.k * f, 0.2, 2);
    view.x = px - ((px - view.x) * k) / view.k; view.y = py - ((py - view.y) * k) / view.k; view.k = k; apply();
  }
  const middle = () => { const r = vp.getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; };
  function fit() {
    const rs = data.nodes.map(rect);
    const W = vp.clientWidth, H = vp.clientHeight;
    if (!rs.length || !W) { view = { x: W / 2 - 190, y: 80, k: 1 }; return apply(); }
    const x1 = Math.min(...rs.map((r) => r.x)), y1 = Math.min(...rs.map((r) => r.y));
    const x2 = Math.max(...rs.map((r) => r.x + r.w)), y2 = Math.max(...rs.map((r) => r.y + r.h));
    // Fit everything, but never so small that the text can't be read: then start at the top instead.
    const k = clamp(Math.min((W - 64) / (x2 - x1), (H - 120) / (y2 - y1)), W < 600 ? 0.45 : 0.6, 1);
    const top = (H - 70 - (y2 - y1) * k) / 2;
    view = { k, x: Math.max(32, (W - (x2 - x1) * k) / 2) - x1 * k, y: 70 + Math.max(0, top) - y1 * k };
    apply();
  }

  // ---------- dragging ----------
  let held = 0; // drags in progress
  const release = () => { held = Math.max(0, held - 1); if (!held) opts.onIdle?.(); };
  function drag(e: PointerEvent, move: (dx: number, dy: number, ev: PointerEvent) => void, end?: (ev: PointerEvent) => void) {
    e.preventDefault(); e.stopPropagation();
    const t = e.currentTarget as HTMLElement, sx = e.clientX, sy = e.clientY;
    t.setPointerCapture(e.pointerId);
    held++;
    let moved = false, done = false;
    const mv = (ev: PointerEvent) => {
      if (ev.pointerType === "mouse" && ev.buttons === 0) return up(ev); // the release got lost: stop, don't follow a hover
      moved = true; move((ev.clientX - sx) / view.k, (ev.clientY - sy) / view.k, ev);
    };
    const up = (ev: Event) => {
      if (done) return;
      done = true;
      t.removeEventListener("pointermove", mv);
      for (const [o, n] of ends) o.removeEventListener(n, up);
      if (moved) end?.(ev as PointerEvent);
      release();
    };
    // The release can arrive in different places (or not at all, if the window loses focus): listen everywhere.
    const ends: [EventTarget, string][] = [[t, "pointerup"], [t, "pointercancel"], [t, "lostpointercapture"], [window, "pointerup"], [window, "blur"]];
    t.addEventListener("pointermove", mv);
    for (const [o, n] of ends) o.addEventListener(n, up);
  }
  /** Move paragraph n the shortest way out of any paragraph it overlaps (a few rounds, for crowded spots). */
  function unstack(n: TextNode) {
    const gap = 16;
    for (let i = 0; i < 12; i++) {
      const a = rect(n);
      const hit = texts().find((o) => { if (o === n) return false; const b = rect(o);
        return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; });
      if (!hit) break;
      const b = rect(hit);
      const moves: [number, number][] = [[b.x + b.w + gap - a.x, 0], [b.x - gap - (a.x + a.w), 0], [0, b.y + b.h + gap - a.y], [0, b.y - gap - (a.y + a.h)]];
      const [dx, dy] = moves.sort((p, q) => Math.abs(p[0] + p[1]) - Math.abs(q[0] + q[1]))[0];
      n.x = Math.round(n.x + dx); n.y = Math.round(n.y + dy);
      place(els.get(n.id)!, n);
    }
    drawEdges();
  }
  /** Stretch a chapter so it holds a paragraph. */
  function grow(g: GroupNode, n: CanvasNode) {
    const r = rect(n), x1 = Math.min(g.x, r.x - 28), y1 = Math.min(g.y, r.y - 64);
    const x2 = Math.max(g.x + g.width, r.x + r.w + 28), y2 = Math.max(g.y + g.height, r.y + r.h + 28);
    Object.assign(g, { x: Math.round(x1), y: Math.round(y1), width: Math.round(x2 - x1), height: Math.round(y2 - y1) });
  }
  const hover = (g: GroupNode | null | undefined) => { for (const x of groups()) els.get(x.id)?.classList.toggle("hot", x === g); };

  // ---------- paragraphs ----------
  const place = (el: HTMLElement, n: CanvasNode) => {
    el.style.left = n.x + "px"; el.style.top = n.y + "px"; el.style.width = n.width + "px";
    el.style.minHeight = n.type === "text" && n.minHeight ? n.minHeight + "px" : "";
  };
  function makePara(n: TextNode) {
    const el = document.createElement("div");
    el.className = "tc-para"; el.dataset.id = n.id;
    el.innerHTML = `<div class="tc-bar"><button class="tc-grip" type="button" aria-label="Move paragraph" title="Drag to move (hold ⌥ to take it out of its chapter)">⠿</button><button class="tc-del" type="button" aria-label="Delete paragraph" title="Delete paragraph">×</button></div><div class="tc-text"></div><div class="tc-port" title="Drag to another paragraph to draw an arrow"></div><div class="tc-rz tc-rz-e" data-rz="e" title="Drag to change the width"></div><div class="tc-rz tc-rz-s" data-rz="s" title="Drag to change the height (double-click: fit the text)"></div><div class="tc-rz tc-rz-se" data-rz="se" title="Drag to resize (double-click: fit the text)"></div>`;
    place(el, n);
    pl.append(el); els.set(n.id, el);
    const ed = liveEditor(el.querySelector(".tc-text") as HTMLElement, {
      imageUrl: opts.imageUrl, placeholder: "Write a paragraph…",
      onChange: (t) => { const m = node(n.id); if (m?.type === "text") { m.text = t; changed(); } },
    });
    ed.set(n.text);
    eds.set(n.id, ed);
    (el.querySelector(".tc-grip") as HTMLElement).addEventListener("pointerdown", (e) => {
      const m = node(n.id) as TextNode; if (!m) return;
      select({ kind: "node", id: m.id });
      const x0 = m.x, y0 = m.y, from = groupAt(center(m));
      drag(e, (dx, dy) => { m.x = Math.round(x0 + dx); m.y = Math.round(y0 + dy); place(el, m); hover(groupAt(center(m))); drawEdges(); }, (ev) => {
        hover(null);
        unstack(m); // dropped onto another paragraph? slide it just far enough aside that neither covers the other
        const to = groupAt(center(m)) ?? (ev.altKey ? undefined : from); // dragged out: the chapter stretches, unless ⌥ is held
        if (to) grow(to, m);
        renderGroups(); drawEdges(); changed();
      });
    });
    (el.querySelector(".tc-del") as HTMLElement).addEventListener("click", () => removeNode(n.id));
    (el.querySelector(".tc-port") as HTMLElement).addEventListener("pointerdown", (e) => connect(e, n.id));
    // Resize: the right edge sets the width, the bottom edge a minimum height (the text can always make it taller).
    for (const h of el.querySelectorAll<HTMLElement>(".tc-rz")) {
      const dir = h.dataset.rz!;
      h.addEventListener("pointerdown", (e) => {
        const m = node(n.id) as TextNode | undefined; if (!m) return;
        const w0 = m.width, h0 = el.offsetHeight;
        drag(e, (dx, dy) => {
          if (dir !== "s") m.width = Math.round(clamp(w0 + dx, 200, 1600));
          if (dir !== "e") m.minHeight = Math.round(Math.max(60, h0 + dy));
          place(el, m); drawEdges();
        }, changed);
      });
      if (dir !== "e") h.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        const m = node(n.id) as TextNode | undefined;
        if (m?.minHeight) { delete m.minHeight; place(el, m); changed(); }
      });
    }
    el.addEventListener("focusout", () => setTimeout(() => { // drop paragraphs left empty
      const m = node(n.id);
      if (m?.type === "text" && !el.contains(document.activeElement) && !m.text.trim() && !data.edges.some((x) => x.fromNode === m.id || x.toNode === m.id)) removeNode(m.id);
    }, 0));
    ro.observe(el);
  }
  // Heights are measured, not edited: they are kept up to date in the data without counting as a change.
  const ro = new ResizeObserver(() => {
    let grew = false;
    for (const n of texts()) {
      n.height = hOf(n);
      const g = groupAt(center(n)); // same rule as membership: the middle of the paragraph
      if (g) { const before = g.height + g.width; grow(g, n); if (g.height + g.width !== before) grew = true; }
    }
    renderGroups(); drawEdges();
    if (grew) changed();
  });
  function addText(x: number, y: number, text = "") {
    const n: TextNode = { id: uid(), type: "text", text, x: Math.round(x), y: Math.round(y), width: 380, height: 80 };
    data.nodes.push(n); makePara(n);
    const g = groupAt(center(n)); if (g) { grow(g, n); renderGroups(); }
    if (!text) eds.get(n.id)!.focus();
    changed();
    return n;
  }
  function removeNode(id: string) {
    data.nodes = data.nodes.filter((n) => n.id !== id);
    data.edges = data.edges.filter((e) => e.fromNode !== id && e.toNode !== id);
    dropEl(id);
    if (sel?.id === id) sel = null;
    drawEdges(); changed();
  }
  function dropEl(id: string) {
    const ed = eds.get(id); if (ed) { ed.view.destroy(); eds.delete(id); }
    const el = els.get(id); if (el) { ro.unobserve(el); el.remove(); els.delete(id); }
  }

  // ---------- chapters ----------
  function renderGroups() {
    for (const g of groups()) {
      const el = els.get(g.id) ?? makeGroup(g);
      Object.assign(el.style, { left: g.x + "px", top: g.y + "px", width: g.width + "px", height: g.height + "px" });
      const label = el.querySelector(".tc-glabel") as HTMLInputElement;
      if (document.activeElement !== label && label.value !== (g.label ?? "")) label.value = g.label ?? "";
    }
  }
  function makeGroup(g: GroupNode) {
    const el = document.createElement("div");
    el.className = "tc-group"; el.dataset.id = g.id;
    el.innerHTML = `<div class="tc-ghead"><button class="tc-grip" type="button" aria-label="Move chapter" title="Drag to move the chapter with its paragraphs">⠿</button><input class="tc-glabel" aria-label="Chapter name" placeholder="Chapter"><button class="tc-del" type="button" aria-label="Remove chapter frame" title="Remove the frame (keeps the paragraphs)">×</button></div><div class="tc-grz" title="Drag to resize"></div>`;
    const label = el.querySelector(".tc-glabel") as HTMLInputElement;
    const me = () => node(g.id) as GroupNode | undefined;
    label.addEventListener("input", () => { const m = me(); if (m) { m.label = label.value; changed(); } });
    label.addEventListener("keydown", (e) => { if (e.key === "Enter") label.blur(); });
    (el.querySelector(".tc-grip") as HTMLElement).addEventListener("pointerdown", (e) => {
      const m = me(); if (!m) return;
      // What moves along: sub-chapters lying fully inside, and the paragraphs of this chapter and its sub-chapters.
      const subs = groups().filter((g) => g !== m && contains(m, g));
      const mine = new Set<CanvasNode>([m, ...subs]);
      const members = [...subs, ...texts().filter((n) => { const g = groupAt(center(n)); return !!g && mine.has(g); })]
        .map((n) => [n, n.x, n.y] as const), gx = m.x, gy = m.y;
      const shift = (dx: number, dy: number) => {
        m.x = Math.round(gx + dx); m.y = Math.round(gy + dy);
        for (const [n, x, y] of members) { n.x = Math.round(x + dx); n.y = Math.round(y + dy); if (n.type === "text") place(els.get(n.id)!, n); }
        renderGroups(); drawEdges();
      };
      drag(e, shift, () => {
        // Dropped partly onto another chapter? Push it just far enough aside, so no paragraphs change chapter.
        // (Dropped completely inside a bigger chapter is fine: it becomes a sub-chapter.)
        let dx = m.x - gx, dy = m.y - gy;
        for (let i = 0; i < 12; i++) {
          const hit = groups().find((g) => !mine.has(g) && !contains(g, m) && overlaps(g, m, 24));
          if (!hit) break;
          const moves = [hit.x + hit.width + 24 - m.x, hit.x - 24 - (m.x + m.width)].map((d) => [d, 0])
            .concat([hit.y + hit.height + 24 - m.y, hit.y - 24 - (m.y + m.height)].map((d) => [0, d]));
          const [mx, my] = moves.sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]))[0];
          dx += mx; dy += my; shift(dx, dy);
        }
        changed();
      });
    });
    (el.querySelector(".tc-grz") as HTMLElement).addEventListener("pointerdown", (e) => {
      const m = me(); if (!m) return;
      const w0 = m.width, h0 = m.height;
      drag(e, (dx, dy) => { m.width = Math.round(Math.max(240, w0 + dx)); m.height = Math.round(Math.max(160, h0 + dy)); renderGroups(); }, changed);
    });
    (el.querySelector(".tc-del") as HTMLElement).addEventListener("click", () => {
      data.nodes = data.nodes.filter((n) => n.id !== g.id); dropEl(g.id); changed();
    });
    gl.append(el); els.set(g.id, el);
    return el;
  }
  function addGroup() {
    const c = toWorld(middle().cx, middle().cy);
    const g: GroupNode = { id: uid(), type: "group", label: "", x: Math.round(c.x - 380), y: Math.round(c.y - 220), width: 760, height: 440 };
    data.nodes.unshift(g);
    renderGroups(); (els.get(g.id)!.querySelector(".tc-glabel") as HTMLInputElement).focus(); changed();
  }

  // ---------- arrows ----------
  function anchor(r: Rect, t: Pt): [Pt, Side] {
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2, dx = t.x - cx, dy = t.y - cy;
    let s: Side, p: Pt;
    if (Math.abs(dx) * r.h >= Math.abs(dy) * r.w) {
      s = dx > 0 ? "right" : "left";
      p = { x: dx > 0 ? r.x + r.w : r.x, y: clamp(cy + (dy * (r.w / 2)) / Math.max(1, Math.abs(dx)), r.y + 14, r.y + r.h - 14) };
    } else {
      s = dy > 0 ? "bottom" : "top";
      p = { x: clamp(cx + (dx * (r.h / 2)) / Math.max(1, Math.abs(dy)), r.x + 18, r.x + r.w - 18), y: dy > 0 ? r.y + r.h : r.y };
    }
    return [{ x: p.x + DIR[s][0] * 6, y: p.y + DIR[s][1] * 6 }, s];
  }
  function drawEdges() {
    eg.replaceChildren(); labels.replaceChildren();
    edel.hidden = true;
    for (const e of data.edges) {
      const A = node(e.fromNode), B = node(e.toNode);
      if (!A || !B) continue;
      const [p1, s1] = anchor(rect(A), center(B)), [p2, s2] = anchor(rect(B), center(A));
      e.fromSide = s1; e.toSide = s2; // derived from the layout, like the heights
      const c = clamp(Math.hypot(p2.x - p1.x, p2.y - p1.y) / 3, 30, 140);
      const c1 = { x: p1.x + DIR[s1][0] * c, y: p1.y + DIR[s1][1] * c }, c2 = { x: p2.x + DIR[s2][0] * c, y: p2.y + DIR[s2][1] * c };
      const d = `M${p1.x} ${p1.y}C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${p2.x} ${p2.y}`;
      const g = document.createElementNS(NS, "g");
      const on = sel?.kind === "edge" && sel.id === e.id;
      if (on) g.setAttribute("class", "sel");
      for (const cls of ["hit", "vis"]) {
        const p = document.createElementNS(NS, "path");
        p.setAttribute("d", d); p.setAttribute("class", cls);
        if (cls === "vis") { if (e.toEnd !== "none") p.setAttribute("marker-end", on ? "url(#tc-ah-sel)" : "url(#tc-ah)"); }
        else p.addEventListener("pointerdown", (ev) => { ev.stopPropagation(); select({ kind: "edge", id: e.id }); });
        g.append(p);
      }
      eg.append(g);
      const mid = { x: (p1.x + 3 * c1.x + 3 * c2.x + p2.x) / 8, y: (p1.y + 3 * c1.y + 3 * c2.y + p2.y) / 8 };
      if (e.label) { // short words on the arrow ("so", "because"); always plain text
        const l = document.createElement("span");
        l.className = "tc-elabel"; l.textContent = e.label;
        l.style.left = mid.x + "px"; l.style.top = mid.y + "px";
        labels.append(l);
      }
      if (on) {
        edel.hidden = false;
        edel.style.left = mid.x + "px";
        edel.style.top = mid.y + (e.label ? 26 : 0) + "px";
      }
    }
  }
  function connect(e: PointerEvent, from: string) {
    e.preventDefault(); e.stopPropagation();
    const port = e.currentTarget as HTMLElement, n = node(from); if (!n) return;
    const a = center(n);
    port.setPointerCapture(e.pointerId);
    held++;
    const temp = document.createElementNS(NS, "path");
    temp.setAttribute("class", "temp"); svg.append(temp);
    const target = (ev: PointerEvent) => (document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".tc-para") as HTMLElement | null);
    let done = false;
    const mv = (ev: PointerEvent) => {
      if (ev.pointerType === "mouse" && ev.buttons === 0) return up(new PointerEvent("pointercancel"));
      const p = toWorld(ev.clientX, ev.clientY);
      temp.setAttribute("d", `M${a.x} ${a.y}L${p.x} ${p.y}`);
      const t = target(ev);
      for (const c of pl.children) c.classList.toggle("target", c === t && t.dataset.id !== from);
    };
    const up = (ev: PointerEvent) => {
      if (done) return;
      done = true;
      port.removeEventListener("pointermove", mv); port.removeEventListener("pointerup", up); port.removeEventListener("pointercancel", up);
      port.removeEventListener("lostpointercapture", up); removeEventListener("blur", cancel);
      temp.remove();
      for (const c of pl.children) c.classList.remove("target");
      queueMicrotask(release);
      const to = ev.type === "pointerup" ? target(ev)?.dataset.id : undefined;
      if (to && to !== from && !data.edges.some((x) => x.fromNode === from && x.toNode === to)) {
        data.edges.push({ id: uid(), fromNode: from, toNode: to, toEnd: "arrow" });
        drawEdges(); changed();
      }
    };
    const cancel = () => up(new PointerEvent("pointercancel"));
    port.addEventListener("pointermove", mv); port.addEventListener("pointerup", up); port.addEventListener("pointercancel", up);
    port.addEventListener("lostpointercapture", up); addEventListener("blur", cancel);
  }

  // ---------- selection ----------
  function select(s: typeof sel) {
    sel = s;
    for (const c of pl.children) c.classList.toggle("sel", s?.kind === "node" && (c as HTMLElement).dataset.id === s.id);
    drawEdges();
  }
  const delEdge = () => { if (sel?.kind === "edge") { const id = sel.id; data.edges = data.edges.filter((x) => x.id !== id); select(null); changed(); } };
  edel.addEventListener("pointerdown", (e) => e.stopPropagation());
  edel.addEventListener("click", delEdge);
  const onKey = (e: KeyboardEvent) => {
    if (!host.isConnected || host.closest("[hidden]")) return;
    const t = e.target as HTMLElement;
    if ((e.key === "Delete" || e.key === "Backspace") && sel && !t.closest?.(".cm-content, input, textarea")) {
      e.preventDefault();
      if (sel.kind === "edge") delEdge(); else removeNode(sel.id);
    }
  };
  addEventListener("keydown", onKey);

  // ---------- panning and zooming ----------
  const pts = new Map<number, Pt>();
  const isBg = (t: EventTarget | null) => t instanceof Element && !t.closest(".tc-para, .tc-ghead, .tc-grz, button, input");
  vp.addEventListener("pointerdown", (e) => {
    if (!isBg(e.target)) return;
    if (pts.size === 0) { select(null); (document.activeElement as HTMLElement | null)?.blur?.(); }
    vp.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  vp.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId)) return;
    if (e.pointerType === "mouse" && e.buttons === 0) { pts.delete(e.pointerId); return; } // release got lost
    const before = [...pts.values()].map((p) => ({ ...p }));
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const after = [...pts.values()];
    if (after.length === 1) { view.x += after[0].x - before[0].x; view.y += after[0].y - before[0].y; apply(); return; }
    const mid = (l: Pt[]) => ({ x: (l[0].x + l[1].x) / 2, y: (l[0].y + l[1].y) / 2 }), dist = (l: Pt[]) => Math.hypot(l[0].x - l[1].x, l[0].y - l[1].y) || 1;
    const m0 = mid(before), m1 = mid(after);
    view.x += m1.x - m0.x; view.y += m1.y - m0.y;
    zoomAt(m1.x, m1.y, dist(after) / dist(before));
  });
  const lift = (e: PointerEvent) => pts.delete(e.pointerId);
  vp.addEventListener("pointerup", lift); vp.addEventListener("pointercancel", lift); vp.addEventListener("lostpointercapture", lift);
  addEventListener("blur", () => pts.clear());
  vp.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.01));
    else { view.x -= e.deltaX; view.y -= e.deltaY; apply(); }
  }, { passive: false });
  vp.addEventListener("dblclick", (e) => {
    if (!isBg(e.target)) return;
    const p = toWorld(e.clientX, e.clientY);
    addText(p.x - 40, p.y - 20);
  });
  host.querySelector(".tc-tools")!.addEventListener("click", (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>("[data-a]")?.dataset.a;
    if (a === "para") { const c = toWorld(middle().cx, middle().cy); addText(c.x - 190, c.y - 40); }
    if (a === "chapter") addGroup();
    if (a === "fit") fit();
  });
  host.querySelector(".tc-zoom")!.addEventListener("click", (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>("[data-a]")?.dataset.a;
    if (a) zoomAt(middle().cx, middle().cy, a === "in" ? 1.2 : 1 / 1.2);
  });

  // ---------- taking in a document ----------
  function reconcile() {
    host.classList.toggle("tc-empty", !data.nodes.length);
    const ids = new Set(data.nodes.map((n) => n.id));
    for (const id of [...els.keys()]) if (!ids.has(id)) dropEl(id);
    renderGroups();
    for (const n of texts()) {
      const el = els.get(n.id);
      if (!el) { makePara(n); continue; }
      place(el, n);
      const ed = eds.get(n.id)!;
      if (ed.text() !== n.text) ed.set(n.text);
    }
    if (sel && !node(sel.id) && !data.edges.some((e) => e.id === sel!.id)) sel = null;
    requestAnimationFrame(() => { renderGroups(); drawEdges(); });
  }

  return {
    load(doc, at) {
      for (const id of [...els.keys()]) dropEl(id);
      data = doc; sel = null;
      reconcile();
      if (at && [at.x, at.y, at.k].every(Number.isFinite)) { view = { x: at.x, y: at.y, k: clamp(at.k, 0.2, 2) }; apply(); }
      else requestAnimationFrame(() => requestAnimationFrame(fit));
    },
    viewport: () => ({ ...view }),
    busy: () => held > 0,
    insert(md, at) {
      const under = at ? (document.elementFromPoint(at.clientX, at.clientY)?.closest(".tc-para") as HTMLElement | null)
        : (document.activeElement?.closest?.(".tc-para") as HTMLElement | null);
      const ed = under?.dataset.id ? eds.get(under.dataset.id) : undefined;
      if (ed) return ed.insertBlock(md); // a drop already put the cursor where the image landed
      const c = at ?? middle(), p = toWorld("clientX" in c ? c.clientX : c.cx, "clientY" in c ? c.clientY : c.cy);
      const n = addText(p.x - 40, p.y - 20, md);
      setTimeout(() => { unstack(n); changed(); }, 700); // once the image has its height: don't cover a neighbour
    },
    remove(md) {
      for (const n of texts()) if (n.text.includes(md)) { n.text = n.text.replace(md, "").trim(); eds.get(n.id)?.set(n.text); changed(); }
    },
    update(doc) { data = doc; reconcile(); },
    doc: () => data,
    destroy() { removeEventListener("keydown", onKey); ro.disconnect(); for (const id of [...els.keys()]) dropEl(id); host.replaceChildren(); },
  };
}
