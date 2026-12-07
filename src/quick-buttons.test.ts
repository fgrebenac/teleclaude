import { describe, it, expect } from "vitest";
import {
  buildQuickKeyboard, labelWidth, markQuickTapped, parseQuickButton, validateQuickButtons,
  QUICK_PREFIX, QUICK_SEND_MAX_BYTES, QUICK_USED,
} from "./quick-buttons.js";

const approve = { label: "✅ Approve", send: "approve PR #12" };
const merge = { label: "🔀 Squash merge", send: "squash-merge PR #12" };
const skip = { label: "Skip", send: "skip PR #12" };

describe("quick buttons", () => {
  it("carries the send text in callback_data, two short labels per row", () => {
    const kb = buildQuickKeyboard([approve, skip, merge]);
    expect(kb).toEqual([
      [{ text: "✅ Approve", callback_data: "qb:approve PR #12" }, { text: "Skip", callback_data: "qb:skip PR #12" }],
      [{ text: "🔀 Squash merge", callback_data: "qb:squash-merge PR #12" }],
    ]);
    for (const row of kb) for (const b of row) expect(Buffer.byteLength(b.callback_data, "utf8")).toBeLessThanOrEqual(64);
  });

  it("gives long labels a full row so Telegram doesn't truncate them", () => {
    const long = (label: string, send: string) => ({ label, send });
    const kb = buildQuickKeyboard([
      long("🚀 Merge + Test on device", "merge and test"),
      long("🔍 Merge only, no test", "merge only"),
      approve, skip,
      long("🧠 Plan: critique the prompt", "plan critique"),
      skip,
    ]);
    expect(kb.map((r) => r.map((b) => b.text))).toEqual([
      ["🚀 Merge + Test on device"],
      ["🔍 Merge only, no test"],
      ["✅ Approve", "Skip"],
      ["🧠 Plan: critique the prompt"],
      ["Skip"],
    ]);
  });

  it("measures emoji as double width", () => {
    expect(labelWidth("Skip")).toBe(4);
    expect(labelWidth("✅ Approve")).toBe(10);
    expect(labelWidth("✏️ x")).toBe(4);
  });

  it("round-trips through parse and ignores other callbacks", () => {
    expect(parseQuickButton(buildQuickKeyboard([merge])[0][0].callback_data)).toBe("squash-merge PR #12");
    expect(parseQuickButton(QUICK_USED)).toBeNull();
    expect(parseQuickButton("ask:pick:1:0")).toBeNull();
    expect(parseQuickButton(QUICK_PREFIX + "  ")).toBeNull();
  });

  it("rejects send text over the callback_data budget, counting bytes not chars", () => {
    expect(validateQuickButtons([approve, merge])).toBeNull();
    expect(validateQuickButtons([{ label: "x", send: "a".repeat(QUICK_SEND_MAX_BYTES) }])).toBeNull();
    expect(validateQuickButtons([{ label: "x", send: "a".repeat(QUICK_SEND_MAX_BYTES + 1) }])).toMatch(/max 61/);
    expect(validateQuickButtons([{ label: "x", send: "š".repeat(31) }])).toMatch(/62 bytes/);
    expect(validateQuickButtons([{ label: "x", send: " " }])).toMatch(/empty/);
  });

  it("marks only the tapped button as used", () => {
    const kb = buildQuickKeyboard([approve, merge]);
    const after = markQuickTapped(kb, "qb:approve PR #12");
    expect(after[0][0]).toEqual({ text: "✓ ✅ Approve", callback_data: QUICK_USED });
    expect(after[0][1]).toEqual(kb[0][1]);
    expect(kb[0][0].callback_data).toBe("qb:approve PR #12");
  });
});
