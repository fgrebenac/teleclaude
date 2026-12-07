/**
 * Persistent action buttons (`send_buttons` tool). A tap delivers the button's
 * `send` text into the topic exactly as if the user had typed it, so a button
 * grants nothing a whitelisted user couldn't already do by typing.
 *
 * The text travels inside callback_data itself, so nothing is stored and a
 * button keeps working across restarts, fresh sessions and days of waiting.
 * The price is Telegram's 64-byte callback_data cap.
 */

export const QUICK_PREFIX = "qb:";
export const QUICK_USED = "qb-used";
const CALLBACK_DATA_MAX_BYTES = 64;
export const QUICK_SEND_MAX_BYTES = CALLBACK_DATA_MAX_BYTES - QUICK_PREFIX.length;
/**
 * Widest label (in labelWidth units) that still renders uncut in half a row on
 * a phone. Measured off an iPhone screenshot: "🚀 Merge + Test…" was the most a
 * half-width button showed, so anything wider gets a row of its own.
 */
export const HALF_ROW_MAX_WIDTH = 14;

export interface QuickButton {
  label: string;
  send: string;
}

export interface InlineButton {
  text: string;
  callback_data: string;
}

/** Returns an error message for the first button whose `send` can't fit, or null. */
export function validateQuickButtons(buttons: readonly QuickButton[]): string | null {
  for (const b of buttons) {
    if (!b.send.trim()) return `button "${b.label}": send text is empty`;
    const bytes = Buffer.byteLength(b.send, "utf8");
    if (bytes > QUICK_SEND_MAX_BYTES) {
      return `button "${b.label}": send text is ${bytes} bytes, max ${QUICK_SEND_MAX_BYTES} (Telegram callback limit) — use a short command`;
    }
  }
  return null;
}

/** Rough on-screen width of a label: one unit per character, two per emoji. */
export function labelWidth(label: string): number {
  let w = 0;
  for (const ch of label) {
    if (/\p{Extended_Pictographic}/u.test(ch)) w += 2;
    else if (!/[\u200d\ufe0f]/.test(ch)) w += 1; // joiners/variation selectors take no space
  }
  return w;
}

/**
 * Two buttons share a row only when both labels fit half a row; otherwise
 * each gets a full row. A fixed two-per-row grid made Telegram truncate
 * longer labels ("🧠 Plan: critique…") so the choices were unreadable.
 */
export function buildQuickKeyboard(buttons: readonly QuickButton[]): InlineButton[][] {
  const toInline = (b: QuickButton): InlineButton => ({ text: b.label, callback_data: QUICK_PREFIX + b.send });
  const fitsHalf = (b: QuickButton) => labelWidth(b.label) <= HALF_ROW_MAX_WIDTH;
  const rows: InlineButton[][] = [];
  for (let i = 0; i < buttons.length; i++) {
    const b = buttons[i];
    const next = buttons[i + 1];
    if (next && fitsHalf(b) && fitsHalf(next)) {
      rows.push([toInline(b), toInline(next)]);
      i++;
    } else {
      rows.push([toInline(b)]);
    }
  }
  return rows;
}

export function parseQuickButton(data: string): string | null {
  if (!data.startsWith(QUICK_PREFIX)) return null;
  const text = data.slice(QUICK_PREFIX.length);
  return text.trim() ? text : null;
}

/** The keyboard after a tap: the tapped button turns into an inert "✓ label", the rest stay live. */
export function markQuickTapped<B extends { text: string }>(
  keyboard: readonly (readonly B[])[],
  data: string,
): (B | InlineButton)[][] {
  return keyboard.map((row) => row.map((b) =>
    "callback_data" in b && b.callback_data === data ? { text: `✓ ${b.text}`, callback_data: QUICK_USED } : b,
  ));
}
