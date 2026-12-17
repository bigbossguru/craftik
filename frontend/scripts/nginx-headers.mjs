// public/_headers → nginx: the site's response headers in one place, served by the web container.
// Cloudflare Pages semantics: every rule whose path matches adds its headers, "! Name" drops what
// earlier rules set. nginx forgets the server's add_header inside a location that has its own, so
// every location gets all the headers that apply to it.
//   node scripts/nginx-headers.mjs public/_headers > headers.conf
import { readFileSync } from "node:fs";

function parse(text) {
  const rules = [];
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!line.startsWith(" ")) {
      const glob = line.trim();
      const re = new RegExp(`^${glob.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
      rules.push({ glob, re, set: [], drop: [] });
    } else if (line.trim().startsWith("!")) rules.at(-1).drop.push(line.trim().slice(1).trim().toLowerCase());
    else {
      const [name, ...value] = line.trim().split(":");
      rules.at(-1).set.push([name.trim(), value.join(":").trim()]);
    }
  }
  return rules;
}

function merged(rules, path) {
  const out = new Map(); // lower-case name → [name, value]
  for (const rule of rules.filter((r) => r.re.test(path))) {
    for (const name of rule.drop) out.delete(name);
    for (const [name, value] of rule.set) {
      const key = name.toLowerCase();
      out.set(key, out.has(key) ? [name, `${out.get(key)[1]}, ${value}`] : [name, value]);
    }
  }
  return [...out.values()];
}

const lines = (headers, indent) =>
  headers.map(([n, v]) => `${indent}add_header ${n} "${v.replace(/"/g, '\\"')}" always;`).join("\n");

export function toNginx(text) {
  const rules = parse(text);
  const out = ["# Generated from public/_headers by scripts/nginx-headers.mjs — do not edit.", lines(merged(rules, "/"), "")];
  for (const rule of rules) {
    if (rule.glob === "/*") continue;
    if (!rule.glob.endsWith("*") || rule.glob.slice(0, -1).includes("*")) {
      throw new Error(`only "/prefix*" paths are supported: ${rule.glob}`);
    }
    const prefix = rule.glob.slice(0, -1);
    out.push(`location ^~ ${prefix} {\n${lines(merged(rules, `${prefix}x`), "  ")}\n  try_files $uri =404;\n}`);
  }
  return `${out.join("\n\n")}\n`;
}

if (process.argv[2]) process.stdout.write(toNginx(readFileSync(process.argv[2], "utf8")));
