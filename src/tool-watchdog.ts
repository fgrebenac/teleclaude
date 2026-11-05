/**
 * Stuck-tool watchdog timings, from config (`defaults.toolWarnMinutes` /
 * `defaults.toolAlertMinutes`). Each is independent and either can be off:
 * the soft notice is mostly noise for long builds and tests (most finish
 * shortly after the 2-minute mark), while the hard alert is the only remedy
 * for a tool that truly hangs — both are the user's call.
 */
export const DEFAULT_TOOL_WARN_MINUTES = 2;
export const DEFAULT_TOOL_ALERT_MINUTES = 5;

export interface ToolWatchdogTimings {
  /** Soft notice delay from tool start, or null when off. */
  warnMs: number | null;
  /** Hard alert delay from tool start, or null when off. */
  alertMs: number | null;
}

function minutesToMs(value: unknown, fallback: number): number | null {
  // Anything that isn't a usable non-negative number keeps the default: a typo
  // in config.json must not silently disable an alert.
  const min = typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
  return min === 0 ? null : Math.round(min * 60_000);
}

export function toolWatchdogTimings(defaults: { toolWarnMinutes?: unknown; toolAlertMinutes?: unknown } | undefined): ToolWatchdogTimings {
  return {
    warnMs: minutesToMs(defaults?.toolWarnMinutes, DEFAULT_TOOL_WARN_MINUTES),
    alertMs: minutesToMs(defaults?.toolAlertMinutes, DEFAULT_TOOL_ALERT_MINUTES),
  };
}

/** "5 minutes", "90 seconds" — for the hard alert text. */
export function formatDuration(ms: number): string {
  const sec = Math.round(ms / 1000);
  if (sec % 60 !== 0) return `${sec} seconds`;
  const min = sec / 60;
  return min === 1 ? "1 minute" : `${min} minutes`;
}
