// Local mode for the notes page (development only): `npm run notes:local` serves /notes/?local, which reads and
// writes a local copy of the notes repository instead of GitHub. Changes on disk (from an agent's script) are pushed
// to the page at once, and the page's changes are written to disk at once. "Sync" commits and pushes.
//
// Safety: this plugin only exists in `astro dev`, which listens on localhost. Requests must come from this page:
// the Host must be local, and every write needs a custom header, which other websites can't send without CORS approval.
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync, watch } from "node:fs";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";

const ALLOWED = (p) => p === "board.json" || /^images\/[\w.-]+$/.test(p) || /^canvases\/[^/\\]+\.canvas$/.test(p);
const sha = (buf) => createHash("sha1").update(buf).digest("hex");

export function notesLocal(dir) {
  const root = resolve(dir);
  const file = (p) => {
    if (typeof p !== "string" || p.includes("..") || !ALLOWED(p)) return null;
    const f = resolve(root, p);
    return f.startsWith(root + sep) ? f : null;
  };
  const clients = new Set();
  return {
    name: "notes-local",
    apply: "serve",
    configureServer(server) {
      if (!existsSync(join(root, ".git"))) {
        server.config.logger.warn(`[notes-local] ${root} is not a clone of the notes repository; local mode is off.`);
        return;
      }
      server.config.logger.info(`[notes-local] local notes: ${root}  →  /notes/?local`);
      // Tell open pages about every change on disk (the page ignores its own writes by comparing hashes).
      const pending = new Map();
      watch(root, { recursive: true }, (_e, name) => {
        if (!name) return;
        const p = name.split(sep).join("/");
        if (p.startsWith(".git") || !ALLOWED(p)) return;
        clearTimeout(pending.get(p));
        pending.set(p, setTimeout(() => { pending.delete(p); for (const c of clients) c.write(`data: ${JSON.stringify(p)}\n\n`); }, 40));
      });

      server.middlewares.use("/__notes", async (req, res) => {
        const send = (code, body, type = "application/json") => {
          res.statusCode = code; res.setHeader("Content-Type", type); res.setHeader("Cache-Control", "no-store");
          res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
        };
        const host = (req.headers.host ?? "").replace(/:\d+$/, "");
        if (!["localhost", "127.0.0.1", "[::1]"].includes(host)) return send(403, { error: "local only" });
        const write = req.method !== "GET";
        if (write && req.headers["x-notes-local"] !== "1") return send(403, { error: "missing header" });
        const u = new URL(req.url, "http://localhost");
        const route = u.pathname;
        try {
          if (route === "/events") {
            res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
            res.write(": ok\n\n");
            clients.add(res);
            const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
            req.on("close", () => { clients.delete(res); clearInterval(ping); });
            return;
          }
          if (route === "/list") {
            const names = existsSync(join(root, "canvases")) ? await readdir(join(root, "canvases")) : [];
            return send(200, names.filter((n) => n.endsWith(".canvas")).map((n) => n.slice(0, -7)).sort());
          }
          if (route === "/sync" && req.method === "POST") {
            const script = join(root, "canvas.mjs");
            if (!existsSync(script)) return send(500, { error: "canvas.mjs is missing in the notes folder" });
            execFile(process.execPath, [script, "sync"], { cwd: root, timeout: 120_000 }, (err, out, errOut) =>
              send(err ? 500 : 200, { ok: !err, out: String(out || "") + String(errOut || "") }));
            return;
          }
          if (route !== "/file") return send(404, { error: "unknown" });
          const f = file(u.searchParams.get("path"));
          if (!f) return send(400, { error: "path not allowed" });
          const current = existsSync(f) ? await readFile(f) : null;
          if (req.method === "GET") {
            if (!current) return send(404, { error: "not found" });
            res.setHeader("X-Sha", sha(current));
            return send(200, current, "application/octet-stream");
          }
          if (req.method === "DELETE") { if (current) await rm(f); return send(200, { ok: true }); }
          if (req.method === "PUT") {
            const expected = req.headers["x-expect-sha"];
            if (expected !== undefined && (current ? sha(current) : "") !== expected) return send(409, { error: "changed on disk" });
            const chunks = [];
            for await (const c of req) chunks.push(c);
            const body = Buffer.concat(chunks);
            await mkdir(dirname(f), { recursive: true });
            const tmp = `${f}.${process.pid}.tmp`;
            await writeFile(tmp, body); await rename(tmp, f); // never leave a half-written file
            return send(200, { sha: sha(body), path: relative(root, f) });
          }
          send(405, { error: "method" });
        } catch (e) { send(500, { error: String(e?.message ?? e) }); }
      });
    },
  };
}
