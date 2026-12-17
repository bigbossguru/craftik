import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./client", () => ({
  apiUrl: (path: string) => path,
  api: { GET: vi.fn(async () => ({ data: { id: "result", name: "a_edited.pdf" } })) },
}));

import { runJob } from "./jobs";

class FakeEventSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  static last: FakeEventSource;
  readyState = FakeEventSource.OPEN;
  onerror: (() => void) | null = null;
  private listeners: ((e: MessageEvent<string>) => void)[] = [];
  constructor() {
    FakeEventSource.last = this;
  }
  addEventListener(_: string, listener: (e: MessageEvent<string>) => void) {
    this.listeners.push(listener);
  }
  close() {
    this.readyState = FakeEventSource.CLOSED;
  }
  status(status: string, extra: object = {}) {
    const data = JSON.stringify({ status, progress: 1, result_file_id: null, error_code: null, ...extra });
    this.listeners.forEach((l) => l({ data } as MessageEvent<string>));
  }
  drop(readyState: number) {
    this.readyState = readyState;
    this.onerror?.();
  }
}

const start = async () => ({ data: { job_id: "job" } });
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("runJob", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("survives a dropped connection that the browser reconnects", async () => {
    vi.stubGlobal("EventSource", FakeEventSource);
    const result = runJob(start);
    await flush();
    FakeEventSource.last.drop(FakeEventSource.CONNECTING);
    FakeEventSource.last.status("done", { result_file_id: "result" });
    await expect(result).resolves.toMatchObject({ id: "result" });
  });

  it("fails when the connection is closed for good", async () => {
    vi.stubGlobal("EventSource", FakeEventSource);
    const result = runJob(start);
    await flush();
    FakeEventSource.last.drop(FakeEventSource.CLOSED);
    await expect(result).rejects.toMatchObject({ code: "network" });
  });
});
