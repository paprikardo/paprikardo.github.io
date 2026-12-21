// Storage backend: a private GitHub repository, accessed from the browser with a
// fine-grained token (Contents read/write on that one repo only).
import type { Board } from "./model";
import type { CanvasDoc } from "./canvasModel";

export class Conflict extends Error {}
export class AuthError extends Error {}

export type Backend = {
  load(): Promise<{ board: unknown | null; sha: string | null }>;
  save(board: Board, sha: string | null): Promise<string>; // returns the new sha
  putImage(path: string, blob: Blob): Promise<void>;
  getImage(path: string): Promise<Blob>;
  remove(path: string): Promise<void>;
  /** Text canvases: one JSON Canvas file per canvas, canvases/<name>.canvas. */
  listCanvases(): Promise<string[]>;
  loadCanvas(name: string): Promise<{ doc: unknown; sha: string } | null>;
  saveCanvas(name: string, doc: CanvasDoc, sha: string | null): Promise<string>; // Conflict if sha is stale
  removeCanvas(name: string): Promise<void>;
  /** Local mode only: called with the path of every file that changes on disk. */
  watch?(cb: (path: string) => void): void;
  /** Local mode only: commit and push the local copy, pulling in changes from GitHub. */
  sync?(): Promise<string>;
};

export const canvasPath = (name: string) => `canvases/${name}.canvas`;
/** File names that work on every system and in URLs. */
export const cleanCanvasName = (name: string) => name.replace(/[\\/:*?"<>|#%\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
/** Same layout as Obsidian writes: tabs. */
export const canvasText = (doc: CanvasDoc) => JSON.stringify(doc, null, "\t");

const BOARD = "board.json";

const bytesToB64 = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const textToB64 = (t: string) => bytesToB64(new TextEncoder().encode(t));
const b64ToText = (b: string) => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\s/g, "")), (c) => c.charCodeAt(0)));

export function github(repo: string, token: string): Backend {
  const root = `https://api.github.com/repos/${repo}`;
  const url = (path: string) => `${root}/contents/${path.split("/").map(encodeURIComponent).join("/")}`;
  const headers = (accept = "application/vnd.github+json"): HeadersInit => ({
    Authorization: `Bearer ${token}`, Accept: accept, "X-GitHub-Api-Version": "2022-11-28",
  });

  // Every write is a commit on the same branch, so writes must not overlap.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const p = queue.then(fn, fn);
    queue = p.catch(() => {});
    return p;
  };

  async function req(u: string, init: RequestInit = {}, accept?: string) {
    const r = await fetch(u, {
      cache: "no-store", ...init,
      headers: { ...headers(accept), ...(init.body ? { "Content-Type": "application/json" } : {}) },
    });
    if (r.status === 401) throw new AuthError("GitHub rejected the token (expired or mistyped?).");
    if (r.status === 403 && r.headers.get("x-ratelimit-remaining") !== "0")
      throw new AuthError("The token has no write access to this repository (needs Contents: Read and write).");
    return r;
  }
  const fail = async (r: Response) => new Error(`GitHub ${r.status}: ${(await r.text()).slice(0, 160)}`);

  async function meta(path: string) {
    const r = await req(url(path));
    if (r.status === 404) return null;
    if (!r.ok) throw await fail(r);
    return r.json();
  }

  function put(path: string, content: string, sha: string | null, message: string) {
    return serial(async () => {
      const r = await req(url(path), { method: "PUT", body: JSON.stringify({ message, content, ...(sha ? { sha } : {}) }) });
      if (r.status === 409 || r.status === 422) throw new Conflict("Changed on another device.");
      if (!r.ok) throw await fail(r);
      return (await r.json()).content.sha as string;
    });
  }

  async function loadText(path: string) {
    const m = await meta(path);
    if (!m) return null;
    let text: string;
    if (m.encoding === "base64" && m.content) text = b64ToText(m.content);
    else {
      const r = await req(`${root}/git/blobs/${m.sha}`, {}, "application/vnd.github.raw+json");
      if (!r.ok) throw await fail(r);
      text = await r.text();
    }
    return { text, sha: m.sha as string };
  }

  return {
    async listCanvases() {
      const r = await req(url("canvases"));
      if (r.status === 404) return [];
      if (!r.ok) throw await fail(r);
      const list = (await r.json()) as { name: string; type: string }[];
      return list.filter((f) => f.type === "file" && f.name.endsWith(".canvas")).map((f) => f.name.slice(0, -7));
    },
    async loadCanvas(name) {
      const f = await loadText(canvasPath(name));
      return f && { doc: JSON.parse(f.text), sha: f.sha };
    },
    saveCanvas: (name, doc, sha) => put(canvasPath(name), textToB64(canvasText(doc)), sha, `Update canvas ${name}`),
    async removeCanvas(name) { await this.remove(canvasPath(name)); },
    async load() {
      const m = await meta(BOARD);
      if (!m) {
        const r = await req(root);
        if (r.status === 404) throw new Error(`Repository ${repo} not found, or the token can't access it.`);
        if (!r.ok) throw await fail(r);
        return { board: null, sha: null };
      }
      let text: string;
      if (m.encoding === "base64" && m.content) text = b64ToText(m.content);
      else {
        // Files over 1 MB come without inline content; fetch the blob instead.
        const r = await req(`${root}/git/blobs/${m.sha}`, {}, "application/vnd.github.raw+json");
        if (!r.ok) throw await fail(r);
        text = await r.text();
      }
      return { board: JSON.parse(text), sha: m.sha as string };
    },
    save: (board, sha) => put(BOARD, textToB64(JSON.stringify(board, null, 1)), sha, "Update notes"),
    async putImage(path, blob) {
      await put(path, bytesToB64(new Uint8Array(await blob.arrayBuffer())), null, "Add image");
    },
    async getImage(path) {
      const r = await req(url(path), {}, "application/vnd.github.raw+json");
      if (!r.ok) throw await fail(r);
      return r.blob();
    },
    async remove(path) {
      const m = await meta(path);
      if (!m) return;
      await serial(async () => {
        const r = await req(url(path), { method: "DELETE", body: JSON.stringify({ message: "Remove image", sha: m.sha }) });
        if (!r.ok && r.status !== 404) throw await fail(r);
      });
    },
  };
}

/** Downscale screenshots/photos before upload so the repo stays small. */
export async function compress(file: Blob, max = 1600): Promise<Blob> {
  if (!/^image\/(png|jpeg|webp|heic|heif|bmp)$/.test(file.type)) return file;
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); } catch { return file; }
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  const ctx = c.getContext("2d")!;
  const encode = (type: string) => new Promise<Blob | null>((res) => c.toBlob(res, type, 0.85));
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  let out = await encode("image/webp");
  if (!out || out.type !== "image/webp") {
    // No WebP encoder (older Safari): JPEG on white, since JPEG has no transparency.
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    out = await encode("image/jpeg");
  }
  bmp.close();
  return out && (out.size < file.size || s < 1) ? out : file;
}

export const extOf = (type: string) => ({ "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg" })[type] ?? "bin";
