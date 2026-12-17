import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The production Content-Security-Policy, as Cloudflare Pages serves it.
const headers = readFileSync(path.join(__dirname, "../../public/_headers"), "utf8");
const [csp, workerCsp] = [...headers.matchAll(/Content-Security-Policy: (.+)/g)].map((m) => m[1]);
const directive = (name: string, policy = csp) =>
  policy.split(";").map((d) => d.trim().split(/\s+/)).find(([n]) => n === name)!.slice(1);

describe("production CSP", () => {
  it("lets in pictures from the API, wherever the API is", () => {
    const api = directive("connect-src").filter((s) => s.startsWith("https://"));
    expect(api.length).toBeGreaterThan(0);
    for (const origin of api) expect(directive("img-src")).toContain(origin);
  });

  it("lets only the camera worker eval (OpenCV.js needs it), never the pages", () => {
    expect(directive("script-src")).not.toContain("'unsafe-eval'");
    expect(headers).toMatch(/^\/_next\/static\/chunks\/turbopack-worker-\*\n {2}! Content-Security-Policy$/m);
    expect(directive("script-src", workerCsp)).toEqual(expect.arrayContaining(["'unsafe-eval'", "'wasm-unsafe-eval'"]));
  });
});
