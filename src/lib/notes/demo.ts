// Dev-only in-memory backend (open /notes/?demo with `npm run dev`). Not part of the production build.
import type { Backend } from "./storage";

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
  return {
    async load() { return { board: structuredClone(board), sha: `v${n}` }; },
    async save(b, sha) { if (sha !== `v${n}`) throw new Error("conflict"); board = structuredClone(b); return `v${++n}`; },
    async putImage(p, blob) { files.set(p, blob); },
    async getImage(p) { const b = files.get(p); if (!b) throw new Error("missing"); return b; },
    async remove(p) { files.delete(p); },
  };
}
