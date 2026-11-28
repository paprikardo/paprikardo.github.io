// Data model of the notes board. Everything lives in one JSON file (board.json) in the
// private notes repository; images are separate files under images/.
export type Note = {
  id: string;
  title: string;
  text: string;
  images: string[]; // repo paths, e.g. images/ab12cd34-x9y8.webp
  x: number; // position on the graph (top-left corner)
  y: number;
  group?: string;
  color?: number; // optional colour index chosen by the user
  created: string;
  updated: string;
};
export type Edge = { id: string; from: string; to: string };
/** A frame on the graph. x/y/w/h is the frame the user set; it always grows to fit its notes.
 *  w = 0 means "no stored frame yet" (just wrap the notes). */
export type Group = { id: string; name: string; color: number; x: number; y: number; w: number; h: number };
export type Board = { version: 1; notes: Note[]; edges: Edge[]; groups: Group[] };

export const GROUP_COLORS = 5;

export const uid = () => {
  const a = new Uint8Array(6);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => (b % 36).toString(36)).join("") + Date.now().toString(36).slice(-2);
};

export const emptyBoard = (): Board => ({ version: 1, notes: [], edges: [], groups: [] });

/** Accept whatever is in board.json and return a well-formed board. */
export function normalize(raw: any): Board {
  const b = emptyBoard();
  const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);
  const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : 0);
  const now = new Date().toISOString();
  for (const n of Array.isArray(raw?.notes) ? raw.notes : []) {
    if (!n || typeof n.id !== "string") continue;
    b.notes.push({
      id: n.id, title: str(n.title), text: str(n.text),
      images: Array.isArray(n.images) ? n.images.filter((p: unknown) => typeof p === "string") : [],
      x: num(n.x), y: num(n.y), group: typeof n.group === "string" ? n.group : undefined,
      color: typeof n.color === "number" ? Math.abs(Math.round(n.color)) % GROUP_COLORS : undefined,
      created: str(n.created, now), updated: str(n.updated, now),
    });
  }
  for (const g of Array.isArray(raw?.groups) ? raw.groups : []) {
    if (g && typeof g.id === "string") b.groups.push({
      id: g.id, name: str(g.name, "Group"), color: Math.abs(Math.round(num(g.color))) % GROUP_COLORS,
      x: num(g.x), y: num(g.y), w: Math.max(0, num(g.w)), h: Math.max(0, num(g.h)),
    });
  }
  const ids = new Set(b.notes.map((n) => n.id));
  const gids = new Set(b.groups.map((g) => g.id));
  for (const n of b.notes) if (n.group && !gids.has(n.group)) n.group = undefined;
  for (const e of Array.isArray(raw?.edges) ? raw.edges : []) {
    if (e && ids.has(e.from) && ids.has(e.to) && e.from !== e.to) b.edges.push({ id: str(e.id) || uid(), from: e.from, to: e.to });
  }
  return b;
}

/** Next group colour not used yet. */
export const nextColor = (b: Board) => {
  const used = new Set(b.groups.map((g) => g.color));
  return [...Array(GROUP_COLORS).keys()].find((c) => !used.has(c)) ?? b.groups.length % GROUP_COLORS;
};

/** Nudge a position until it doesn't sit exactly on top of another note. */
export function placeFree(b: Board, x: number, y: number) {
  x = Math.round(x); y = Math.round(y);
  while (b.notes.some((n) => Math.abs(n.x - x) < 24 && Math.abs(n.y - y) < 24)) { x += 28; y += 28; }
  return { x, y };
}
