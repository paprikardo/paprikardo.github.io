// Dev-only backend for local mode (/notes/?local with `npm run notes:local`): reads and writes the local copy of the
// notes repository through the dev server (scripts/notes-local.mjs). Not part of the production build.
import { Conflict, canvasPath, canvasText, type Backend } from "./storage";

const H = { "X-Notes-Local": "1" };
const url = (path: string) => `/__notes/file?path=${encodeURIComponent(path)}`;
async function check(r: Response) {
  if (r.status === 409) throw new Conflict("Changed on disk.");
  if (!r.ok) throw new Error(`Local server ${r.status}: ${(await r.text()).slice(0, 160)}`);
  return r;
}
async function getText(path: string) {
  const r = await fetch(url(path), { cache: "no-store" });
  if (r.status === 404) return null;
  await check(r);
  return { text: await r.text(), sha: r.headers.get("X-Sha")! };
}
async function put(path: string, body: BodyInit, sha: string | null | undefined) {
  const headers: Record<string, string> = { ...H };
  if (sha !== undefined) headers["X-Expect-Sha"] = sha ?? ""; // "" = the file must not exist yet
  const r = await check(await fetch(url(path), { method: "PUT", headers, body }));
  return (await r.json()).sha as string;
}

export function local(): Backend {
  return {
    async load() {
      const f = await getText("board.json");
      return f ? { board: JSON.parse(f.text), sha: f.sha } : { board: null, sha: null };
    },
    save: (board, sha) => put("board.json", JSON.stringify(board, null, 1), sha),
    async putImage(path, blob) { await put(path, blob, undefined); },
    async getImage(path) { return (await check(await fetch(url(path)))).blob(); },
    async remove(path) { await check(await fetch(url(path), { method: "DELETE", headers: H })); },
    async listCanvases() { return (await check(await fetch("/__notes/list", { cache: "no-store" }))).json(); },
    async loadCanvas(name) {
      const f = await getText(canvasPath(name));
      return f && { doc: JSON.parse(f.text), sha: f.sha };
    },
    saveCanvas: (name, doc, sha) => put(canvasPath(name), canvasText(doc), sha),
    async removeCanvas(name) { await this.remove(canvasPath(name)); },
    watch(cb) {
      const es = new EventSource("/__notes/events");
      es.onmessage = (e) => { try { cb(JSON.parse(e.data)); } catch {} };
    },
    async sync() {
      const r = await fetch("/__notes/sync", { method: "POST", headers: H });
      const j = await r.json().catch(() => ({ out: "" }));
      if (!r.ok) throw new Error(j.out || j.error || `Sync failed (${r.status})`);
      return j.out as string;
    },
  };
}
