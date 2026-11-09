/**
 * Per-topic serial work queue, run OFF Grammy's update loop.
 *
 * The bot polls with plain `bot.start()`, which handles updates one at a time:
 * an awaited handler stalls every topic behind it. File uploads are the worst
 * offender — Telegram's `getFile` was observed (2026-11-09) hanging ~2 minutes
 * per call before answering 504, and three photos in one topic froze the whole
 * bot for 6–8 minutes. Media handlers therefore detach their download+delivery
 * onto this queue and return immediately.
 *
 * Ordering within a topic is preserved: while a topic has queued work, its
 * text messages join the same queue instead of overtaking it (so "check the
 * screenshot" never reaches Claude before the screenshot). Topics with nothing
 * queued keep the old inline path untouched.
 */
export class TopicQueue {
  private tails = new Map<string, Promise<void>>();
  private depth = new Map<string, number>();

  constructor(private onError: (key: string, err: unknown) => void = () => {}) {}

  /** True while `key` has queued or running work. */
  isBusy(key: string): boolean {
    return (this.depth.get(key) ?? 0) > 0;
  }

  /**
   * Append `task` to the topic's chain. Never rejects — a failing task is
   * reported via onError and the chain moves on (a detached rejection would
   * otherwise reach the process-level unhandledRejection handler).
   */
  enqueue(key: string, task: () => Promise<void>): Promise<void> {
    this.depth.set(key, (this.depth.get(key) ?? 0) + 1);
    const prev = this.tails.get(key) ?? Promise.resolve();
    const run = prev
      .then(task)
      .catch((err) => { this.onError(key, err); })
      .finally(() => {
        const left = (this.depth.get(key) ?? 1) - 1;
        if (left <= 0) {
          this.depth.delete(key);
          // Only drop the tail if nothing was chained after us.
          if (this.tails.get(key) === run) this.tails.delete(key);
        } else {
          this.depth.set(key, left);
        }
      });
    this.tails.set(key, run);
    return run;
  }
}
