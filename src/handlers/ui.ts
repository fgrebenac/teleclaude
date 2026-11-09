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

/** getFile with a per-attempt timeout and a single retry on transient failures. */
export async function getFileWithRetry(
  api: GetFileApi,
  fileId: string,
  timeoutMs = GET_FILE_TIMEOUT_MS,
  attempts = 2,
): Promise<{ file_path?: string }> {
  let lastErr: unknown;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await api.getFile(fileId, AbortSignal.timeout(timeoutMs));
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      log(`[getFile] attempt ${i}/${attempts} failed: ${msg}`);
      if (i === attempts || !isRetryableGetFileError(err)) break;
    }
  }
  throw lastErr;
}

/** Download a Telegram file to a local path. */
export async function downloadFile(bot: Bot, fileId: string, destPath: string): Promise<void> {
  // grammy types its signal with the abort-controller polyfill; a native
  // AbortSignal works at runtime (verified), the types just don't line up.
  const file = await getFileWithRetry({ getFile: (id, signal) => bot.api.getFile(id, signal as never) }, fileId);
  if (!file.file_path) throw new Error("Telegram returned no file path");
  const url = `https://api.telegram.org/file/bot${bot.token}/${file.file_path}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(FILE_DOWNLOAD_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`Telegram file download failed: ${response.status}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  writeFileSync(destPath, buffer);
}
