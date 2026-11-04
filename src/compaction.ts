/**
 * Compaction notices: tell an idle-time compaction apart from a context-full one.
 *
 * Claude Code (2.1.3xx) compacts a long conversation while the session is idle,
 * shortly before the 1h prompt cache expires (setting `idleCompaction`, default
 * on; it fires at ~90% of the cache TTL after the last turn, only above 200k
 * tokens by default). Its hooks are the same PreCompact/PostCompact pair a threshold
 * compaction fires, and the `trigger` field can't be trusted to separate them:
 * the transcript records an idle compaction as `trigger: "auto"`. What does
 * separate them is turn state, which the daemon already knows: an idle
 * compaction runs only between turns, with no message in flight and nothing
 * happening for most of an hour. A threshold compaction runs inside a turn.
 */

/** No hook activity for this long (and nothing delivered) = the session is idle.
 *  Idle compaction needs ~54 min of quiet; real turns emit hooks every few
 *  seconds to minutes. 10 min leaves a wide margin on both sides. */
export const IDLE_COMPACT_QUIET_MS = 10 * 60_000;

export interface CompactionContext {
  /** Messages delivered since the last completed turn. */
  pendingTurnCount: number;
  /** Time of the previous authenticated hook callback for this process, if any. */
  lastHookAt: number | undefined;
  now: number;
}

export function isIdleCompaction(ctx: CompactionContext): boolean {
  if (ctx.pendingTurnCount > 0) return false;
  if (ctx.lastHookAt === undefined) return false;
  return ctx.now - ctx.lastHookAt >= IDLE_COMPACT_QUIET_MS;
}

/** Text for the compaction start; null = say nothing. */
export function compactStartNotice(idle: boolean): string | null {
  // An idle compaction isn't something the user needs to wait on; the single
  // notice on completion is enough.
  return idle ? null : "⚠️ Context nearly full — compacting...";
}

export function compactDoneNotice(idle: boolean): string {
  return idle
    ? "💤 Compacted while idle — Claude Code summarizes long sessions before the prompt cache expires. Earlier details are now summarized."
    : "✅ Context compacted. Earlier details may be summarized.";
}
