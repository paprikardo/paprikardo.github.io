// Small Markdown helpers for note cards and search. The editor itself is live.ts.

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
