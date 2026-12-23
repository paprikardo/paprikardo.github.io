// The note editor: one sheet of plain Markdown where the marks (**, #, [](…), $…$) are hidden and the text is
// shown formatted, until the cursor is inside; then the source comes back. Built on CodeMirror.
// Security: note text is only ever shown as text (CodeMirror, textContent) or through KaTeX with trust off.
// Nothing here turns note content into HTML, because the GitHub token lives in this origin's localStorage.
import { EditorState, StateField, StateEffect, EditorSelection, Annotation, type Range } from "@codemirror/state";
import { EditorView, Decoration, WidgetType, keymap, placeholder, type DecorationSet } from "@codemirror/view";
import { history, historyKeymap, defaultKeymap, indentWithTab } from "@codemirror/commands";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { markdown, markdownLanguage, markdownKeymap } from "@codemirror/lang-markdown";
import type { SyntaxNode } from "@lezer/common";
import katex from "katex";
import "katex/dist/katex.min.css";
import "katex/contrib/mhchem"; // \ce{NADPH + H+ -> NADP+} chemistry
import "@fontsource/jetbrains-mono/latin-400.css";

type Make = (view: EditorView) => HTMLElement;
class Widget extends WidgetType {
  constructor(readonly key: string, readonly make: Make, readonly from: number | null = null, readonly h = -1) { super(); }
  eq(o: Widget) { return o.key === this.key && o.from === this.from; }
  get estimatedHeight() { return this.h; }
  toDOM(view: EditorView) {
    const el = this.make(view);
    if (this.from !== null) {
      const at = this.from;
      el.addEventListener("mousedown", (e) => { // click a formula, image or table: edit its source
        e.preventDefault(); view.dispatch({ selection: { anchor: at } }); view.focus();
      });
    }
    return el;
  }
  ignoreEvent() { return true; }
}
const el = (tag: string, cls: string, text?: string) => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; };
const mathEl = (tex: string, block: boolean): Make => () => {
  const e = el(block ? "div" : "span", block ? "m-block" : "m-inline");
  katex.render(tex, e, { displayMode: block, throwOnError: false, trust: false, strict: "ignore" });
  return e;
};
const hide = Decoration.replace({});
const mark = (c: string) => Decoration.mark({ class: c });
const line = (c: string) => Decoration.line({ class: c });
const bullet = Decoration.replace({ widget: new Widget("bullet", () => el("span", "lv-bullet", "•")) });
const box = (done: boolean) => Decoration.replace({ widget: new Widget("box" + done, (view) => {
  const c = el("input", "lv-task") as HTMLInputElement;
  c.type = "checkbox"; c.checked = done; c.setAttribute("aria-label", "Done");
  c.addEventListener("mousedown", (e) => e.preventDefault());
  c.addEventListener("click", () => {
    const p = view.posAtDOM(c);
    view.dispatch({ changes: { from: p + 1, to: p + 2, insert: done ? " " : "x" } });
  });
  return c;
}) });
const STYLE: Record<string, string> = { StrongEmphasis: "lv-b", Emphasis: "lv-i", Strikethrough: "lv-s", InlineCode: "lv-code" };
const CONTAINER = new Set(["Document", "Paragraph", "BulletList", "OrderedList", "ListItem", "Blockquote", "Task"]);

const setFocus = StateEffect.define<boolean>();
const focused = StateField.define<boolean>({
  create: () => false,
  update: (v, tr) => tr.effects.reduce((a, e) => (e.is(setFocus) ? e.value : a), v),
});
const remote = Annotation.define<boolean>();

/** A table as a grid of plain-text cells (inline marks stripped). */
function tableEl(text: string, node: SyntaxNode): Make {
  const rows: string[][] = [];
  for (let r = node.firstChild; r; r = r.nextSibling) {
    if (r.name !== "TableHeader" && r.name !== "TableRow") continue;
    rows.push(r.getChildren("TableCell").map((c) => text.slice(c.from, c.to).trim()));
  }
  return (view) => {
    const wrap = el("div", "lv-table"), t = document.createElement("table");
    rows.forEach((cells, i) => {
      const tr = t.insertRow();
      for (const c of cells) {
        const cell = el(i ? "td" : "th", "");
        // Plain text, with $math$ drawn by KaTeX (as everywhere else; never as HTML).
        let last = 0;
        for (const m of c.matchAll(/(?<![\\$])\$(?![\s$])((?:\\.|[^\\$])+?)(?<!\s)\$(?!\d)/g)) {
          cell.append(c.slice(last, m.index).replace(/[*_~`]/g, ""), mathEl(m[1], false)(view));
          last = m.index! + m[0].length;
        }
        cell.append(c.slice(last).replace(/[*_~`]/g, ""));
        tr.append(cell);
      }
    });
    wrap.append(t);
    return wrap;
  };
}

function build(state: EditorState, imageUrl: (path: string) => Promise<string>): DecorationSet {
  const out: Range<Decoration>[] = [], doc = state.doc, text = doc.toString(), on = state.field(focused);
  const add = (d: Decoration, from: number, to = from) => out.push(d.range(from, to));
  const touch = (from: number, to: number) => on && state.selection.ranges.some((r) => r.from <= to && r.to >= from);
  const lineOn = (pos: number) => { const l = doc.lineAt(pos); return touch(l.from, l.to); };
  const eachLine = (from: number, to: number, f: (l: { from: number; to: number; number: number; text: string }) => void) => {
    for (let p = from; p <= to;) { const l = doc.lineAt(p); f(l); p = l.to + 1; }
  };
  const tree = ensureSyntaxTree(state, doc.length, 100) ?? syntaxTree(state);

  // Math first, so Markdown doesn't format the underscores and asterisks inside a formula.
  // Inline math follows the pandoc rule, so "$5 and $10" stays text.
  const code: [number, number][] = [], math: [number, number][] = [];
  tree.iterate({ enter: (n) => {
    if (n.name === "FencedCode" || n.name === "InlineCode" || n.name === "CodeBlock") code.push([n.from, n.to]);
    if (n.name === "Table" && !touch(n.from, n.to)) code.push([n.from, n.to]); // the table draws its own formulas
  } });
  const within = (list: [number, number][], a: number, b: number) => list.some(([f, t]) => a < t && b > f);
  for (const m of text.matchAll(/\$\$([\s\S]+?)\$\$|(?<![\\$])\$(?![\s$])((?:\\.|[^\\$\n])+?)(?<!\s)\$(?!\d)/g)) {
    const from = m.index!, to = from + m[0].length;
    if (within(code, from, to)) continue;
    math.push([from, to]);
    const a = doc.lineAt(from), b = doc.lineAt(to);
    const display = m[1] !== undefined;
    const block = display && !text.slice(a.from, from).trim() && !text.slice(to, b.to).trim();
    const tex = (m[1] ?? m[2]).trim();
    const w = new Widget("m" + block + tex, mathEl(tex, display), from + (block ? 2 : 1), block ? 60 : -1);
    if (!touch(from, to)) {
      if (block) add(Decoration.replace({ widget: w, block: true }), a.from, b.to);
      else if (a.number === b.number) add(Decoration.replace({ widget: w }), from, to);
    } else {
      add(mark("lv-src"), from, to);
      if (block) add(Decoration.widget({ widget: w, block: true, side: 1 }), b.to); // result stays in view while typing
    }
  }

  tree.iterate({ enter: (n) => {
    const { name, from, to } = n;
    // Skip syntax inside or across a formula, but still style what merely contains one (**bold $x$**).
    if (!CONTAINER.has(name) && !/Heading/.test(name) && math.some(([f, t]) => from < t && to > f && !(from <= f && to >= t))) return false;
    if (STYLE[name]) {
      add(mark(STYLE[name]), from, to);
      const show = touch(from, to);
      for (let c = n.node.firstChild; c; c = c.nextSibling) if (/Mark$/.test(c.name)) add(show ? mark("lv-syn") : hide, c.from, c.to);
    } else if (/^ATXHeading/.test(name)) {
      add(line("lv-h lv-h" + name.slice(-1)), doc.lineAt(from).from);
      const h = n.node.firstChild;
      if (h) add(lineOn(from) ? mark("lv-syn") : hide, h.from, Math.min(h.to + 1, to));
    } else if (/^SetextHeading/.test(name)) {
      add(line("lv-h lv-h" + name.slice(-1)), doc.lineAt(from).from);
    } else if (name === "Blockquote") eachLine(from, to, (l) => add(line("lv-quote"), l.from));
    else if (name === "QuoteMark") add(lineOn(from) ? mark("lv-syn") : hide, from, text[to] === " " ? to + 1 : to);
    else if (name === "ListMark") {
      if (/^\s\[[ xX]\]\s/.test(text.slice(to, to + 5))) add(hide, from, to + 1);
      else if (/[-*+]/.test(text[from])) { if (/\s/.test(text[to] ?? "")) add(bullet, from, to); }
      else add(mark("lv-num"), from, to);
    } else if (name === "TaskMarker") {
      const done = /x/i.test(text[from + 1]);
      add(box(done), from, to);
      if (done) add(line("lv-done"), doc.lineAt(from).from);
    } else if (name === "Link") {
      const marks = n.node.getChildren("LinkMark"), url = n.node.getChild("URL");
      if (!url || marks.length < 2) return;
      const href = text.slice(url.from, url.to);
      add(Decoration.mark({ class: "lv-link", attributes: { "data-href": href, title: "⌘/Ctrl-click to open" } }), from, to);
      if (touch(from, to)) { add(mark("lv-syn"), from, from + 1); add(mark("lv-syn"), marks[1].from, to); }
      else { add(hide, from, from + 1); add(hide, marks[1].from, to); }
    } else if (name === "Image") {
      const url = n.node.getChild("URL"); if (!url) return false;
      const src = text.slice(url.from, url.to);
      const w = new Widget("i" + src, () => {
        const f = el("span", "lv-img"), img = new Image();
        img.alt = "";
        if (src.startsWith("images/")) imageUrl(src).then((u) => (img.src = u), () => f.replaceChildren(el("span", "lv-missing", "image not found")));
        else if (/^https:/i.test(src)) img.src = src;
        f.append(img);
        return f;
      }, from + 2);
      if (touch(from, to)) { add(mark("lv-src"), from, to); add(Decoration.widget({ widget: w, side: 1 }), to); }
      else add(Decoration.replace({ widget: w }), from, to);
      return false;
    } else if (name === "FencedCode") {
      const first = doc.lineAt(from).number, last = doc.lineAt(to).number, show = touch(from, to);
      eachLine(from, to, (l) => {
        add(line("lv-pre" + (l.number === first ? " lv-pre-a" : "") + (l.number === last ? " lv-pre-z" : "")), l.from);
        const fence = l.number === first || (l.number === last && /^\s*(```|~~~)/.test(l.text));
        if (fence && l.to > l.from) add(show ? mark("lv-syn") : hide, l.from, l.to);
      });
      return false;
    } else if (name === "Table") {
      if (!touch(from, to)) {
        const a = doc.lineAt(from), b = doc.lineAt(to);
        add(Decoration.replace({ widget: new Widget("t" + text.slice(from, to), tableEl(text, n.node), from), block: true }), a.from, b.to);
      } else eachLine(from, to, (l) => add(line("lv-tsrc"), l.from));
      return false;
    } else if (name === "HorizontalRule" && !lineOn(from)) {
      add(Decoration.replace({ widget: new Widget("hr", () => el("span", "lv-rule")) }), from, to);
    }
  } });
  return Decoration.set(out, true);
}

/** ⌘B / ⌘I / ⌘E: wrap the selection in a mark, or unwrap it. */
const wrap = (m: string) => (view: EditorView) => {
  view.dispatch(view.state.changeByRange((r) => {
    const d = view.state.doc, k = m.length;
    if (d.sliceString(r.from - k, r.from) === m && d.sliceString(r.to, r.to + k) === m)
      return { changes: [{ from: r.from - k, to: r.from }, { from: r.to, to: r.to + k }], range: EditorSelection.range(r.from - k, r.to - k) };
    return { changes: [{ from: r.from, insert: m }, { from: r.to, insert: m }], range: EditorSelection.range(r.from + k, r.to + k) };
  }));
  return true;
};

export type LiveEditor = {
  view: EditorView;
  text(): string;
  /** Replace the whole text (a change from elsewhere), keeping the cursor where it was if possible. */
  set(text: string): void;
  /** Put a block (e.g. an image) at the cursor, on its own line. */
  insertBlock(md: string): void;
  /** Move the cursor to a screen position (used before a drop). */
  moveTo(x: number, y: number): void;
  focus(): void;
};

export function liveEditor(parent: HTMLElement, opts: {
  onChange: (text: string) => void;
  imageUrl: (path: string) => Promise<string>;
  placeholder?: string;
}): LiveEditor {
  const look = StateField.define<DecorationSet>({
    create: (s) => build(s, opts.imageUrl),
    update: (v, tr) => (tr.docChanged || tr.selection || tr.effects.some((e) => e.is(setFocus)) || syntaxTree(tr.state) !== syntaxTree(tr.startState)
      ? build(tr.state, opts.imageUrl) : v),
    provide: (f) => EditorView.decorations.from(f),
  });
  // Image files are handled by the page (upload, then insert); stop CodeMirror from inserting them as text.
  const hasImage = (l?: DataTransfer | null) => [...(l?.files ?? [])].some((f) => f.type.startsWith("image/"));
  const view = new EditorView({ parent, state: EditorState.create({ extensions: [
    focused, look, history(), EditorView.lineWrapping, placeholder(opts.placeholder ?? "Start writing…"),
    EditorView.contentAttributes.of({ "aria-label": "Note text", spellcheck: "true", autocapitalize: "sentences" }),
    EditorView.focusChangeEffect.of((_, f) => setFocus.of(f)),
    keymap.of([{ key: "Mod-b", run: wrap("**") }, { key: "Mod-i", run: wrap("*") }, { key: "Mod-e", run: wrap("`") },
      ...markdownKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
    markdown({ base: markdownLanguage, addKeymap: false }),
    EditorView.updateListener.of((u) => {
      if (u.docChanged && !u.transactions.some((t) => t.annotation(remote))) opts.onChange(u.state.doc.toString());
    }),
    EditorView.domEventHandlers({
      paste: (e) => hasImage(e.clipboardData),
      drop: (e, v) => {
        if (!hasImage(e.dataTransfer)) return false;
        const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
        if (pos !== null) v.dispatch({ selection: { anchor: pos } });
        return true;
      },
      mousedown: (e) => {
        const a = (e.target as Element).closest?.("[data-href]") as HTMLElement | null;
        if (!a || !(e.metaKey || e.ctrlKey) || !/^https?:/i.test(a.dataset.href ?? "")) return false;
        window.open(a.dataset.href, "_blank", "noopener,noreferrer");
        return true;
      },
    }),
  ] }) });

  return {
    view,
    text: () => view.state.doc.toString(),
    set(text) {
      const old = view.state.doc.toString();
      if (old === text) return;
      // Replace only the part that differs, so the cursor before or after it stays put.
      let a = 0; while (a < old.length && a < text.length && old[a] === text[a]) a++;
      let b = 0; while (b < old.length - a && b < text.length - a && old[old.length - 1 - b] === text[text.length - 1 - b]) b++;
      view.dispatch({ changes: { from: a, to: old.length - b, insert: text.slice(a, text.length - b) }, annotations: remote.of(true) });
    },
    insertBlock(md) {
      const { from, to } = view.state.selection.main, d = view.state.doc;
      const pre = from > 0 && d.sliceString(from - 1, from) !== "\n" ? "\n" : "";
      const post = d.sliceString(to, to + 1) === "\n" ? "" : "\n";
      const insert = pre + md + post;
      view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, scrollIntoView: true });
    },
    moveTo(x, y) { const p = view.posAtCoords({ x, y }); if (p !== null) view.dispatch({ selection: { anchor: p } }); },
    focus: () => view.focus(),
  };
}
