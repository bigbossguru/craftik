import { describe, expect, it } from "vitest";

import { createLimiter } from "./limit";

describe("createLimiter", () => {
  it("runs at most n tasks at once, all of them in the end, even after a failure", async () => {
    const limit = createLimiter(2);
    let running = 0;
    let most = 0;
    const task = (fail: boolean) => async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 5));
      running -= 1;
      if (fail) throw new Error("boom");
      return "ok";
    };
    const results = await Promise.allSettled([true, false, false, false, false].map((f) => limit(task(f))));
    expect(most).toBe(2);
    expect(results.map((r) => r.status)).toEqual(["rejected", "fulfilled", "fulfilled", "fulfilled", "fulfilled"]);
  });
});
