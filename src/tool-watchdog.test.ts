import { describe, it, expect } from "vitest";
import { toolWatchdogTimings, formatDuration } from "./tool-watchdog.js";

describe("toolWatchdogTimings", () => {
  it("defaults to the 2-minute notice and 5-minute alert", () => {
    expect(toolWatchdogTimings(undefined)).toEqual({ warnMs: 120_000, alertMs: 300_000 });
    expect(toolWatchdogTimings({})).toEqual({ warnMs: 120_000, alertMs: 300_000 });
  });

  it("0 turns each one off independently", () => {
    expect(toolWatchdogTimings({ toolWarnMinutes: 0 })).toEqual({ warnMs: null, alertMs: 300_000 });
    expect(toolWatchdogTimings({ toolAlertMinutes: 0 })).toEqual({ warnMs: 120_000, alertMs: null });
    expect(toolWatchdogTimings({ toolWarnMinutes: 0, toolAlertMinutes: 0 })).toEqual({ warnMs: null, alertMs: null });
  });

  it("accepts custom and fractional minutes", () => {
    expect(toolWatchdogTimings({ toolWarnMinutes: 4, toolAlertMinutes: 10 })).toEqual({ warnMs: 240_000, alertMs: 600_000 });
    expect(toolWatchdogTimings({ toolWarnMinutes: 1.5 }).warnMs).toBe(90_000);
  });

  it("a malformed value keeps the default instead of disabling the alert", () => {
    expect(toolWatchdogTimings({ toolWarnMinutes: "off", toolAlertMinutes: -1 })).toEqual({ warnMs: 120_000, alertMs: 300_000 });
    expect(toolWatchdogTimings({ toolAlertMinutes: null }).alertMs).toBe(300_000);
  });
});

describe("formatDuration", () => {
  it("reads naturally", () => {
    expect(formatDuration(300_000)).toBe("5 minutes");
    expect(formatDuration(60_000)).toBe("1 minute");
    expect(formatDuration(90_000)).toBe("90 seconds");
  });
});
