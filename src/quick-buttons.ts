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
const BUTTONS_PER_ROW = 2;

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

export function buildQuickKeyboard(buttons: readonly QuickButton[]): InlineButton[][] {
  const rows: InlineButton[][] = [];
  for (let i = 0; i < buttons.length; i += BUTTONS_PER_ROW) {
    rows.push(buttons.slice(i, i + BUTTONS_PER_ROW).map((b) => ({ text: b.label, callback_data: QUICK_PREFIX + b.send })));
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
