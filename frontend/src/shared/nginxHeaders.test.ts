import { describe, expect, it } from "vitest";

import { toNginx } from "../../scripts/nginx-headers.mjs";

const HEADERS = `# comment
/*
  Content-Security-Policy: default-src 'self'; script-src 'self'
  X-Content-Type-Options: nosniff

/_next/static/*
  Cache-Control: public, max-age=31536000, immutable

/_next/static/chunks/turbopack-worker-*
  ! Content-Security-Policy
  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-eval'
`;

const block = (conf: string, path: string) => {
  const start = conf.indexOf(`location ^~ ${path} {`);
  return conf.slice(start, conf.indexOf("}", start));
};

describe("toNginx", () => {
  it("applies _headers the way Cloudflare Pages does, one location per path", () => {
    const conf: string = toNginx(HEADERS);
    // every page: the site policy, no eval
    const site = conf.slice(0, conf.indexOf("location"));
    expect(site).toContain(`add_header Content-Security-Policy "default-src 'self'; script-src 'self'" always;`);
    expect(site).toContain('add_header X-Content-Type-Options "nosniff" always;');
    // the camera worker: its own policy only, plus everything else that matches it
    const worker = block(conf, "/_next/static/chunks/turbopack-worker-");
    expect(worker.match(/Content-Security-Policy/g)).toHaveLength(1);
    expect(worker).toContain("'unsafe-eval'");
    expect(worker).toContain("X-Content-Type-Options");
    expect(worker).toContain("Cache-Control");
    expect(block(conf, "/_next/static/")).not.toContain("unsafe-eval");
  });
});
