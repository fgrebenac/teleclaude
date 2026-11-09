import { writeFileSync } from "fs";
import { Bot } from "grammy";
import { log } from "../log.js";

/**
 * Per-attempt bound on `getFile`. It is a metadata call that normally answers
 * in well under a second; left unbounded it once hung ~2 minutes per call
 * before Telegram answered 504 (2026-11-09).
 */
export const GET_FILE_TIMEOUT_MS = 20_000;
/** Bound on the actual file download (≤20MB — Telegram's bot limit). */
export const FILE_DOWNLOAD_TIMEOUT_MS = 60_000;

interface GetFileApi {
  getFile(fileId: string, signal?: AbortSignal): Promise<{ file_path?: string }>;
}

/**
 * Worth one more try: our own timeout, a network failure, or a Telegram 5xx.
 * A 4xx (bad/expired file id, file too big) won't change on retry.
 */
export function isRetryableGetFileError(err: unknown): boolean {
  const e = err as { error_code?: unknown; name?: unknown; message?: unknown };
  if (typeof e?.error_code === "number") return e.error_code >= 500 || e.error_code === 429;
  return true; // HttpError / AbortError / TimeoutError — transport-level
}

/**
 * Backoff between getFile attempts. Telegram fetches a freshly uploaded file
 * into bot storage on the first getFile; when that fetch is slow it answers
 * 504/hangs (2026-11-09: every new upload failed for 15+ minutes while an
 * already-cached file answered in 0.3s). Retrying later is what can succeed —
 * a longer single wait can't, since Telegram itself gave up at ~120s.
 * Total worst case ≈ 4×20s + 4.2 min ≈ 5.5 min, all off the update loop.
 */
export const GET_FILE_RETRY_DELAYS_MS = [10_000, 60_000, 180_000];

export interface GetFileRetryOptions {
  timeoutMs?: number;
  /** Wait before attempt i+2 (attempts = delays.length + 1). */
  delaysMs?: number[];
  /** Called once per scheduled retry, before its wait. */
  onRetry?: (attempt: number, delayMs: number, err: unknown) => void | Promise<void>;
  sleep?: (ms: number) => Promise<void>;
}

/** getFile with a per-attempt timeout and backoff retries on transient failures. */
export async function getFileWithRetry(
  api: GetFileApi,
  fileId: string,
  opts: GetFileRetryOptions = {},
): Promise<{ file_path?: string }> {
  const timeoutMs = opts.timeoutMs ?? GET_FILE_TIMEOUT_MS;
  const delays = opts.delaysMs ?? GET_FILE_RETRY_DELAYS_MS;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const attempts = delays.length + 1;
  let lastErr: unknown;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await api.getFile(fileId, AbortSignal.timeout(timeoutMs));
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      log(`[getFile] attempt ${i}/${attempts} failed: ${msg}`);
      if (i === attempts || !isRetryableGetFileError(err)) break;
      const delay = delays[i - 1];
      try { await opts.onRetry?.(i, delay, err); } catch { /* a notice failing must not stop the retries */ }
      await sleep(delay);
    }
  }
  throw lastErr;
}

/** Download a Telegram file to a local path. */
export async function downloadFile(
  bot: Bot,
  fileId: string,
  destPath: string,
  onRetry?: GetFileRetryOptions["onRetry"],
): Promise<void> {
  // grammy types its signal with the abort-controller polyfill; a native
  // AbortSignal works at runtime (verified), the types just don't line up.
  const file = await getFileWithRetry({ getFile: (id, signal) => bot.api.getFile(id, signal as never) }, fileId, { onRetry });
  if (!file.file_path) throw new Error("Telegram returned no file path");
  const url = `https://api.telegram.org/file/bot${bot.token}/${file.file_path}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(FILE_DOWNLOAD_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`Telegram file download failed: ${response.status}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  writeFileSync(destPath, buffer);
}
