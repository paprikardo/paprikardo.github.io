// Markdown for notes: rendering (sanitized — the access token lives in this origin's
// localStorage, so note content must never be able to run script) and small helpers.
import { Marked, type TokenizerAndRendererExtension } from "marked";
import DOMPurify from "dompurify";
import katex from "katex";
import "katex/dist/katex.min.css";
import "katex/contrib/mhchem"; // \ce{NADPH + H+ -> NADP+} chemistry

const marked = new Marked({ gfm: true, breaks: true, async: false });

// ---------- math: $inline$ and $$display$$ (KaTeX) ----------
// Inline math follows the pandoc rule so prices like "$5 and $10" stay text: no space right
// inside the dollars, and the closing $ is not followed by a digit.
const tex = (src: string, displayMode: boolean) =>
  katex.renderToString(src, { displayMode, throwOnError: false, trust: false, strict: "ignore" });
const at = (src: string, s: string) => { const i = src.indexOf(s); return i < 0 ? undefined : i; };

const blockMath: TokenizerAndRendererExtension = {
  name: "blockMath", level: "block",
  start: (src) => at(src, "$$"),
  tokenizer(src) {
    const m = /^ {0,3}\$\$([\s\S]+?)\$\$[ \t]*(?:\n|$)/.exec(src);
    if (m) return { type: "blockMath", raw: m[0], text: m[1].trim() };
  },
  renderer: (t) => `<div class="math-block">${tex(t.text, true)}</div>\n`,
};
const inlineMath: TokenizerAndRendererExtension = {
  name: "inlineMath", level: "inline",
  start: (src) => at(src, "$"),
  tokenizer(src) {
    const d = /^\$\$([\s\S]+?)\$\$/.exec(src);
    if (d) return { type: "inlineMath", raw: d[0], text: d[1].trim(), display: true };
    const m = /^\$(?![\s$])((?:\\.|[^\\$\n])+?)(?<!\s)\$(?!\d)/.exec(src);
    if (m) return { type: "inlineMath", raw: m[0], text: m[1], display: false };
  },
  renderer: (t) => tex(t.text, !!t.display),
};
marked.use({ extensions: [blockMath, inlineMath] });

// Images stored in the private repo ("images/…") can't be loaded by URL; keep the path in
// data-src so the browser doesn't request it, and let the caller swap in a blob URL.
DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "IMG") {
    const src = node.getAttribute("src") ?? "";
    if (src.startsWith("images/")) { node.setAttribute("data-src", src); node.removeAttribute("src"); }
    node.setAttribute("loading", "lazy");
  }
  if (node.tagName === "A" && /^https?:/i.test(node.getAttribute("href") ?? "")) {
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noopener noreferrer");
  }
});

/** Render markdown into `el`. Repo images are resolved with `imageUrl`. */
export function renderMarkdown(el: HTMLElement, md: string, imageUrl: (path: string) => Promise<string>) {
  const html = marked.parse(md) as string;
  el.innerHTML = DOMPurify.sanitize(html, { ADD_ATTR: ["target"] });
  for (const img of el.querySelectorAll<HTMLImageElement>("img[data-src]")) {
    imageUrl(img.dataset.src!).then((u) => (img.src = u), () => (img.alt = img.alt || "image not found"));
  }
}

const IMG_RE = /!\[[^\]]*\]\((images\/[^)\s]+)[^)]*\)/g;

/** Repo image paths referenced in the text, in order. */
export const imagesIn = (md: string) => [...md.matchAll(IMG_RE)].map((m) => m[1]);

/** Rough plain text for card snippets and search. */
export function plain(md: string) {
  return md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+(\[[ xX]\]\s+)?/gm, "")
    .replace(/[*_~`]+/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
