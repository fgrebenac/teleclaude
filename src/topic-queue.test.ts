import { describe, it, expect } from "vitest";
import { TopicQueue } from "./topic-queue.js";

const defer = () => {
  let resolve!: () => void;
  const p = new Promise<void>((r) => { resolve = r; });
  return { p, resolve };
};

describe("TopicQueue", () => {
  it("runs one topic's tasks in order, and a later task waits for a slow earlier one", async () => {
    const q = new TopicQueue();
    const order: string[] = [];
    const gate = defer();
    q.enqueue("a", async () => { await gate.p; order.push("file"); });
    const text = q.enqueue("a", async () => { order.push("text"); });
    await Promise.resolve();
    expect(order).toEqual([]);
    expect(q.isBusy("a")).toBe(true);
    gate.resolve();
    await text;
    expect(order).toEqual(["file", "text"]);
    expect(q.isBusy("a")).toBe(false);
  });

  it("does not block other topics behind a hung task", async () => {
    const q = new TopicQueue();
    const hung = defer();
    q.enqueue("a", () => hung.p);
    let ran = false;
    await q.enqueue("b", async () => { ran = true; });
    expect(ran).toBe(true);
    expect(q.isBusy("a")).toBe(true);
    expect(q.isBusy("b")).toBe(false);
    hung.resolve();
  });

  it("a failing task is reported, never rejects, and the chain continues", async () => {
    const errors: string[] = [];
    const q = new TopicQueue((key) => errors.push(key));
    const first = q.enqueue("a", async () => { throw new Error("boom"); });
    let ran = false;
    await q.enqueue("a", async () => { ran = true; });
    await expect(first).resolves.toBeUndefined();
    expect(errors).toEqual(["a"]);
    expect(ran).toBe(true);
    expect(q.isBusy("a")).toBe(false);
  });
});
