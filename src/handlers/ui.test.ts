import { describe, it, expect } from "vitest";
import { getFileWithRetry, isRetryableGetFileError } from "./ui.js";

const grammyErr = (code: number) => Object.assign(new Error(`Call to 'getFile' failed! (${code})`), { error_code: code });

describe("getFileWithRetry", () => {
  it("passes an abort signal and returns on success", async () => {
    let sawSignal = false;
    const res = await getFileWithRetry({ getFile: async (_id, s) => { sawSignal = s instanceof AbortSignal; return { file_path: "x" }; } }, "id");
    expect(res.file_path).toBe("x");
    expect(sawSignal).toBe(true);
  });

  it("times out a hung call and retries once", async () => {
    let calls = 0;
    const api = {
      getFile: (_id: string, signal?: AbortSignal) => {
        calls++;
        if (calls === 1) {
          return new Promise<{ file_path?: string }>((_r, reject) => {
            signal!.addEventListener("abort", () => reject(new Error("aborted")));
          });
        }
        return Promise.resolve({ file_path: "ok" });
      },
    };
    const res = await getFileWithRetry(api, "id", { timeoutMs: 20, delaysMs: [0] });
    expect(res.file_path).toBe("ok");
    expect(calls).toBe(2);
  });

  it("retries a 504 once, then gives up with the last error", async () => {
    let calls = 0;
    const api = { getFile: async () => { calls++; throw grammyErr(504); } };
    await expect(getFileWithRetry(api, "id", { timeoutMs: 20, delaysMs: [0] })).rejects.toThrow("504");
    expect(calls).toBe(2);
  });

  it("does not retry a 4xx", async () => {
    let calls = 0;
    const api = { getFile: async () => { calls++; throw grammyErr(400); } };
    await expect(getFileWithRetry(api, "id", { timeoutMs: 20, delaysMs: [0] })).rejects.toThrow("400");
    expect(calls).toBe(1);
  });

  it("backs off between attempts and notifies on each retry", async () => {
    let calls = 0;
    const slept: number[] = [];
    const retries: number[] = [];
    const api = { getFile: async () => { calls++; if (calls < 3) throw grammyErr(504); return { file_path: "late" }; } };
    const res = await getFileWithRetry(api, "id", {
      timeoutMs: 20,
      delaysMs: [10, 60, 180],
      sleep: async (ms) => { slept.push(ms); },
      onRetry: (attempt) => { retries.push(attempt); },
    });
    expect(res.file_path).toBe("late");
    expect(slept).toEqual([10, 60]);
    expect(retries).toEqual([1, 2]);
  });

  it("a throwing onRetry doesn't abort the retries", async () => {
    let calls = 0;
    const api = { getFile: async () => { calls++; if (calls < 2) throw grammyErr(504); return { file_path: "ok" }; } };
    const res = await getFileWithRetry(api, "id", { timeoutMs: 20, delaysMs: [0], onRetry: () => { throw new Error("tg down"); } });
    expect(res.file_path).toBe("ok");
  });

  it("classifies errors", () => {
    expect(isRetryableGetFileError(grammyErr(502))).toBe(true);
    expect(isRetryableGetFileError(grammyErr(429))).toBe(true);
    expect(isRetryableGetFileError(grammyErr(404))).toBe(false);
    expect(isRetryableGetFileError(new Error("Network request failed"))).toBe(true);
  });
});
