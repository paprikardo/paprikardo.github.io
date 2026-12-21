// Text canvases in the JSON Canvas format (jsoncanvas.org), the same files Obsidian reads:
// text nodes hold Markdown paragraphs, group nodes are chapters, edges are arrows between paragraphs.
import { mergeList } from "./model";

export type Side = "top" | "right" | "bottom" | "left";
/** minHeight is ours (not in JSON Canvas; other apps ignore it): a height set by hand, which the text can still exceed. */
export type TextNode = { id: string; type: "text"; text: string; x: number; y: number; width: number; height: number; minHeight?: number; color?: string };
export type GroupNode = { id: string; type: "group"; label?: string; x: number; y: number; width: number; height: number; color?: string };
export type CanvasNode = TextNode | GroupNode;
export type CanvasEdge = { id: string; fromNode: string; toNode: string; fromSide?: Side; toSide?: Side; toEnd?: "arrow" | "none"; label?: string; color?: string };
export type CanvasDoc = { nodes: CanvasNode[]; edges: CanvasEdge[] };

/** Keep what we understand; drop what would break the view (other node types are kept as they are). */
export function normalizeCanvas(raw: any): CanvasDoc {
  const num = (v: unknown, d = 0) => (typeof v === "number" && isFinite(v) ? Math.round(v) : d);
  const nodes: CanvasNode[] = [];
  for (const n of Array.isArray(raw?.nodes) ? raw.nodes : []) {
    if (!n || typeof n.id !== "string" || nodes.some((m) => m.id === n.id)) continue;
    const box = { x: num(n.x), y: num(n.y), width: Math.max(120, num(n.width, 380)), height: Math.max(40, num(n.height, 120)) };
    if (n.type === "text") {
      const t: TextNode = { ...n, ...box, text: typeof n.text === "string" ? n.text : "" };
      if (t.minHeight !== undefined) { if (typeof t.minHeight === "number" && t.minHeight > 0) t.minHeight = Math.round(t.minHeight); else delete t.minHeight; }
      nodes.push(t);
    }
    else if (n.type === "group") nodes.push({ ...n, ...box, label: typeof n.label === "string" ? n.label : "" });
    else nodes.push({ ...n, ...box }); // file / link nodes from Obsidian: kept as they are, not shown
  }
  nodes.sort((a, b) => Number(b.type === "group") - Number(a.type === "group")); // chapters below paragraphs
  const ids = new Set(nodes.map((n) => n.id));
  const edges: CanvasEdge[] = [];
  for (const e of Array.isArray(raw?.edges) ? raw.edges : []) {
    if (e && typeof e.id === "string" && ids.has(e.fromNode) && ids.has(e.toNode) && e.fromNode !== e.toNode && !edges.some((x) => x.id === e.id)) edges.push({ ...e });
  }
  return { nodes, edges };
}

/** Three-way merge, per paragraph / chapter / arrow and per field: what changed here wins. */
export function mergeCanvas(base: CanvasDoc, local: CanvasDoc, remote: CanvasDoc): CanvasDoc {
  return normalizeCanvas({
    nodes: mergeList(base.nodes, local.nodes, remote.nodes),
    edges: mergeList(base.edges, local.edges, remote.edges),
  });
}
