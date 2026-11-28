// Markdown for notes: rendering (sanitized — the access token lives in this origin's
// localStorage, so note content must never be able to run script) and small helpers.
import { Marked } from "marked";
import DOMPurify from "dompurify";

const marked = new Marked({ gfm: true, breaks: true, async: false });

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
