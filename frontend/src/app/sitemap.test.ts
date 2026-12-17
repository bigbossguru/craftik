import { describe, expect, it } from "vitest";

import { TOOLS } from "@/features/tools/tools";

import sitemap from "./sitemap";

describe("sitemap", () => {
  it("lists the home page, every ready tool and the privacy page, on the site's address", () => {
    const urls = sitemap().map((e) => e.url);
    const expected = ["", ...TOOLS.filter((t) => t.ready).map((t) => `/${t.slug}`), "/privacy"];
    expect(urls).toEqual(expected.map((p) => `https://craftik.app${p}`));
  });
});
