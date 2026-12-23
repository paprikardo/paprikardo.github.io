// Dev-only in-memory backend (open /notes/?demo with `npm run dev`). Not part of the production build.
import { Conflict, type Backend } from "./storage";
import type { CanvasDoc } from "./canvasModel";

export function demo(): Backend {
  const files = new Map<string, Blob>();
  let board: unknown = {
    version: 2,
    boards: [{ id: "main", name: "Main" }, { id: "b2", name: "Wet lab" }],
    groups: [{ id: "g1", name: "Flavin hydride transfer", color: 0, x: -30, y: -50, w: 520, h: 230 }],
    notes: [
      { id: "a", title: "Why NADPH over NADH?", text: "## Question\nWhich residues set **cofactor specificity** in flavin reductases?\n\n- [x] Look at the 2'-phosphate pocket\n- [ ] Compare Rossmann-fold motifs (`GXGXXG`)\n\n> NADPH has the extra phosphate — Arg/Lys nearby?\n\n[UniProt](https://www.uniprot.org)", images: [], x: 0, y: 0, group: "g1", created: "2026-11-20T10:00:00Z", updated: "2026-11-27T10:00:00Z" },
      { id: "b", title: "Hydride transfer distance", text: "Optimal N5–C4 distance ~$3.5\\,\\text{Å}$. Can a design model learn this?\n\n$$k_{\\text{obs}} = A\\,e^{-\\Delta G^{\\ddagger}/RT}$$\n\nCosts $5 and $10 — not math.", images: [], x: 260, y: 30, group: "g1", created: "2026-11-21T10:00:00Z", updated: "2026-11-26T10:00:00Z" },
      { id: "c", title: "PLM embeddings as fitness prior", text: "Try ESM log-likelihoods as a zero-shot filter before wet lab.", images: [], x: 120, y: 260, color: 2, created: "2026-11-22T10:00:00Z", updated: "2026-11-25T10:00:00Z" },
      { id: "d", title: "", text: "Random thought: active learning loop with 96-well plates per round?", images: [], x: 460, y: 280, board: "b2", created: "2026-11-23T10:00:00Z", updated: "2026-11-24T10:00:00Z" },
    ],
    edges: [{ id: "e1", from: "a", to: "b" }, { id: "e2", from: "c", to: "b" }],
  };
  let n = 1;
  const P = (id: string, x: number, y: number, text: string) => ({ id, type: "text" as const, text, x, y, width: 380, height: 160 });
  const canvases = new Map<string, { doc: CanvasDoc; v: number }>([["Entropy", { v: 1, doc: {
    nodes: [
      { id: "info", type: "group", label: "Information theory", x: 0, y: 0, width: 880, height: 640 },
      P("s", 40, 70, "## Surprisal\nHow surprising one outcome is: $I(x) = -\\log_2 p(x)$ bits."),
      P("h", 460, 70, "## Shannon entropy\nThe **average** surprisal: $H(X) = -\\sum_x p(x)\\log_2 p(x)$."),
      P("kl", 40, 360, "## Relative entropy\n$D_{KL}(p\\,\\|\\,q)$: the extra bits for coding $p$ with a code built for $q$."),
      P("idea", 520, 760, "**Idea:** a design objective as a relative entropy?"),
    ],
    edges: [{ id: "e1", fromNode: "s", toNode: "h", toEnd: "arrow" }, { id: "e2", fromNode: "h", toNode: "kl", toEnd: "arrow" }, { id: "e3", fromNode: "kl", toNode: "idea", toEnd: "arrow" }],
  } }]]);
  return {
    async listCanvases() { return [...canvases.keys()]; },
    async loadCanvas(name) { const c = canvases.get(name); return c ? { doc: structuredClone(c.doc), sha: `c${c.v}` } : null; },
    async saveCanvas(name, doc, sha) {
      const c = canvases.get(name);
      if ((c ? `c${c.v}` : null) !== sha) throw new Conflict("conflict");
      const v = (c?.v ?? 0) + 1;
      canvases.set(name, { doc: structuredClone(doc), v });
      return `c${v}`;
    },
    async removeCanvas(name) { canvases.delete(name); },
    async load() { return { board: structuredClone(board), sha: `v${n}` }; },
    async save(b, sha) { if (sha !== `v${n}`) throw new Error("conflict"); board = structuredClone(b); return `v${++n}`; },
    async putImage(p, blob) { files.set(p, blob); },
    async getImage(p) { const b = files.get(p); if (!b) throw new Error("missing"); return b; },
    async remove(p) { files.delete(p); },
  };
}
