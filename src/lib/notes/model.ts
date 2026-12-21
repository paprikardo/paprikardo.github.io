// Data model of the notes. Everything lives in one JSON file (board.json) in the private notes
// repository; images are separate files under images/. The file holds several boards
// ("Main", …); every note and group says which board it is on.
export type Note = {
  id: string;
  title: string;
  text: string; // markdown; images are inline as ![](images/…)
  images: string[]; // every image uploaded for this note (deleted with it), e.g. images/ab12cd34-x9y8.webp
  x: number; // position on the graph (top-left corner)
  y: number;
  board: string; // id of the board it is on
  group?: string;
  color?: number; // optional colour index chosen by the user
  created: string;
  updated: string;
};
export type Edge = { id: string; from: string; to: string };
/** A frame on the graph. x/y/w/h is the frame the user set; it always grows to fit its notes.
 *  w = 0 means "no stored frame yet" (just wrap the notes). */
export type Group = { id: string; board: string; name: string; color: number; x: number; y: number; w: number; h: number };
export type BoardInfo = { id: string; name: string };
export type Board = { version: 2; boards: BoardInfo[]; notes: Note[]; edges: Edge[]; groups: Group[] };

export const MAIN = "main";

export const GROUP_COLORS = 5;

export const uid = () => {
  const a = new Uint8Array(6);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => (b % 36).toString(36)).join("") + Date.now().toString(36).slice(-2);
};

export const emptyBoard = (): Board => ({ version: 2, boards: [{ id: MAIN, name: "Main" }], notes: [], edges: [], groups: [] });

/** Accept whatever is in board.json and return a well-formed board. */
export function normalize(raw: any): Board {
  const b = emptyBoard();
  const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);
  const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : 0);
  const now = new Date().toISOString();
  b.boards = [];
  for (const x of Array.isArray(raw?.boards) ? raw.boards : []) {
    if (x && typeof x.id === "string" && !b.boards.some((y) => y.id === x.id)) b.boards.push({ id: x.id, name: str(x.name, "Board") });
  }
  if (!b.boards.some((x) => x.id === MAIN)) b.boards.unshift({ id: MAIN, name: "Main" });
  const bids = new Set(b.boards.map((x) => x.id));
  const boardOf = (v: unknown) => (typeof v === "string" && bids.has(v) ? v : MAIN);
  const legacy = !(raw?.version >= 2); // v1 kept images in a list under the text
  for (const n of Array.isArray(raw?.notes) ? raw.notes : []) {
    if (!n || typeof n.id !== "string") continue;
    let text = str(n.text);
    if (legacy && Array.isArray(n.images) && n.images.length) {
      text = [text.trimEnd(), ...n.images.filter((p: unknown) => typeof p === "string").map((p: string) => `![](${p})`)].filter(Boolean).join("\n\n");
    }
    b.notes.push({
      id: n.id, title: str(n.title), text,
      images: Array.isArray(n.images) ? n.images.filter((p: unknown) => typeof p === "string") : [],
      x: num(n.x), y: num(n.y), board: boardOf(n.board), group: typeof n.group === "string" ? n.group : undefined,
      color: typeof n.color === "number" ? Math.abs(Math.round(n.color)) % GROUP_COLORS : undefined,
      created: str(n.created, now), updated: str(n.updated, now),
    });
  }
  for (const g of Array.isArray(raw?.groups) ? raw.groups : []) {
    if (g && typeof g.id === "string") b.groups.push({
      id: g.id, board: boardOf(g.board), name: str(g.name, "Group"), color: Math.abs(Math.round(num(g.color))) % GROUP_COLORS,
      x: num(g.x), y: num(g.y), w: Math.max(0, num(g.w)), h: Math.max(0, num(g.h)),
    });
  }
  const ids = new Set(b.notes.map((n) => n.id));
  const gboard = new Map(b.groups.map((g) => [g.id, g.board]));
  for (const n of b.notes) if (n.group && gboard.get(n.group) !== n.board) n.group = undefined;
  for (const e of Array.isArray(raw?.edges) ? raw.edges : []) {
    if (e && ids.has(e.from) && ids.has(e.to) && e.from !== e.to) b.edges.push({ id: str(e.id) || uid(), from: e.from, to: e.to });
  }
  return b;
}

// ---------- merging ----------
// Two tabs or devices can change the board at the same time. On a save conflict we do a
// three-way merge against the last version both sides shared (`base`): per note/arrow/group,
// per field, whatever changed locally wins, everything else is taken from the remote side.
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function mergeObj<T extends object>(base: T | undefined, local: T, remote: T): T {
  if (!base) return local;
  const out: Record<string, unknown> = { ...(remote as unknown as Record<string, unknown>) };
  const b = base as unknown as Record<string, unknown>, l = local as unknown as Record<string, unknown>;
  for (const k of new Set([...Object.keys(l), ...Object.keys(remote), ...Object.keys(b)])) {
    if (!same(l[k], b[k])) {
      if (l[k] === undefined) delete out[k]; else out[k] = l[k];
    }
  }
  return out as T;
}

export function mergeList<T extends { id: string }>(base: T[], local: T[], remote: T[]): T[] {
  const B = new Map(base.map((x) => [x.id, x])), R = new Map(remote.map((x) => [x.id, x]));
  const L = new Map(local.map((x) => [x.id, x]));
  const out: T[] = [];
  for (const id of new Set([...L.keys(), ...R.keys()])) {
    const b = B.get(id), l = L.get(id), r = R.get(id);
    if (l && r) out.push(same(l, r) ? l : mergeObj(b, l, r));
    else if (l) { if (!b || !same(l, b)) out.push(l); }      // added here, or edited here but deleted there
    else if (r) { if (!b || !same(r, b)) out.push(r); }      // added there, or edited there but deleted here
  }
  return out;
}

export function merge(base: Board, local: Board, remote: Board): Board {
  return normalize({
    version: 2,
    boards: mergeList(base.boards, local.boards, remote.boards),
    notes: mergeList(base.notes, local.notes, remote.notes),
    edges: mergeList(base.edges, local.edges, remote.edges),
    groups: mergeList(base.groups, local.groups, remote.groups),
  });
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
