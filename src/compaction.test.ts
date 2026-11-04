import { describe, it, expect } from "vitest";
import { isIdleCompaction, compactStartNotice, compactDoneNotice, IDLE_COMPACT_QUIET_MS } from "./compaction.js";

describe("isIdleCompaction", () => {
  const now = 1_000_000_000;

  it("is idle after a long quiet stretch with nothing in flight", () => {
    // The observed case: last hook at turn end, compaction ~54 min later.
    expect(isIdleCompaction({ pendingTurnCount: 0, lastHookAt: now - 54 * 60_000, now })).toBe(true);
  });

  it("is not idle while a delivered message awaits its turn", () => {
    expect(isIdleCompaction({ pendingTurnCount: 1, lastHookAt: now - 54 * 60_000, now })).toBe(false);
  });

  it("is not idle when hooks fired recently (threshold compaction mid-work)", () => {
    expect(isIdleCompaction({ pendingTurnCount: 0, lastHookAt: now - 30_000, now })).toBe(false);
    expect(isIdleCompaction({ pendingTurnCount: 0, lastHookAt: now - IDLE_COMPACT_QUIET_MS + 1, now })).toBe(false);
  });

  it("is not idle with no hook history (fresh process: claim nothing)", () => {
    expect(isIdleCompaction({ pendingTurnCount: 0, lastHookAt: undefined, now })).toBe(false);
  });
});

describe("compaction notices", () => {
  it("never calls an idle compaction a full context", () => {
    expect(compactStartNotice(true)).toBeNull();
    expect(compactDoneNotice(true)).not.toMatch(/full/i);
  });

  it("keeps a start + done pair for a threshold compaction", () => {
    expect(compactStartNotice(false)).toMatch(/nearly full/);
    expect(compactDoneNotice(false)).toMatch(/compacted/);
  });
});
