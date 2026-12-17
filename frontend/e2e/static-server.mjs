// The built site (out/) served the way Cloudflare Pages serves it: headers from public/_headers
// (every matching rule adds its headers, `! Name` removes earlier ones), page.html for /page,
// and /api passed to the API, so e2e can run the production artefact under its real policy.
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..", "out");
const API = process.env.API_DEV_ORIGIN ?? "http://localhost:8000";
const PORT = Number(process.env.PORT ?? 3100);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".json": "application/json", ".txt": "text/plain", ".svg": "image/svg+xml",
  ".ico": "image/x-icon", ".woff2": "font/woff2", ".png": "image/png", ".ts": "video/mp2t" };

const rules = [];
for (const line of readFileSync(path.join(ROOT, "_headers"), "utf8").split("\n")) {
  if (!line.trim() || line.trim().startsWith("#")) continue;
  if (!line.startsWith(" ")) {
    const glob = line.trim().replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    rules.push({ pattern: new RegExp(`^${glob}$`), set: [], drop: [] });
  } else if (line.trim().startsWith("!")) rules.at(-1).drop.push(line.trim().slice(1).trim().toLowerCase());
  else {
    const [name, ...value] = line.trim().split(":");
    rules.at(-1).set.push([name.trim().toLowerCase(), value.join(":").trim()]);
  }
}
function headersFor(pathname) {
  const out = {};
  for (const rule of rules.filter((r) => r.pattern.test(pathname))) {
    for (const name of rule.drop) delete out[name];
    for (const [name, value] of rule.set) out[name] = out[name] ? `${out[name]}, ${value}` : value;
  }
  return out;
}

http
  .createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) {
      const upstream = http.request(new URL(req.url, API), { method: req.method, headers: req.headers }, (r) => {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      });
      upstream.on("error", () => res.writeHead(502).end());
      return void req.pipe(upstream);
    }
    const name = decodeURIComponent(url.pathname);
    const candidates = [name, `${name}.html`, path.join(name, "index.html")];
    const file = candidates.map((c) => path.join(ROOT, c)).find((f) => f.startsWith(ROOT) && existsSync(f) && statSync(f).isFile());
    if (!file) return void res.writeHead(404, headersFor(url.pathname)).end("not found");
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", ...headersFor(url.pathname) });
    createReadStream(file).pipe(res);
  })
  .listen(PORT, () => console.log(`static site on http://localhost:${PORT}`));
