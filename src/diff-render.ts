/**
 * Self-contained, offline-renderable, mobile-first HTML for a git patch
 * (Telegram's in-app browser has no network access, so everything — CSS, the
 * tiny expand/collapse script, icons — is inline). Same page design as the
 * Icarus-PRs review pages: a "Changes" stat card, a tappable file index,
 * expand/collapse-all, and one collapsible <details> card per file with
 * sticky line numbers. diff2html is used only as a *parser*; the markup is ours.
 *
 * Paired with src/render-images.ts, which feeds this same HTML into puppeteer
 * for the paged-PNG preview — one HTML generator, two delivery shapes. The
 * image path passes `expandAll`, since a screenshot can't open a card.
 */
import { parse } from "diff2html";
import type { DiffFile } from "diff2html/lib/types.js";
import { escapeHtml } from "./telegram-format.js";

/** Above this, Telegram's in-app browser struggles and the .patch/.html split
 *  stops paying for itself — skip the HTML attachment, keep the .patch. */
export const DIFF_HTML_MAX_PATCH_BYTES = 4 * 1024 * 1024;

/** A file card starts open when it changed at most this many lines. */
export const DIFF_HTML_AUTO_OPEN_LINES = 150;

export interface DiffHtmlMeta {
  projectName: string;
  /** `git diff --stat` output, already available from collectGitDiff — shown
   *  above the file-by-file diff so the page doesn't require scrolling to see
   *  the shape of the change. */
  stat: string;
  /** Open every file card regardless of size (image preview: puppeteer
   *  captures what's rendered, and a closed card would show no diff). */
  expandAll?: boolean;
}

const esc = (s: unknown): string => escapeHtml(String(s ?? "")).replace(/"/g, "&quot;");

const CHEV = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6l5 5 5-5"/></svg>';
const EXPAND_ICON = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l5 4 5-4M3 13l5-4 5 4"/></svg>';
const COLLAPSE_ICON = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7l5-4 5 4M3 9l5 4 5-4"/></svg>';

const fileName = (f: DiffFile): string => (f.isDeleted ? f.oldName : f.newName);
const counts = (f: DiffFile): string =>
  `<span class="cnt"><b class="p">+${f.addedLines}</b> <b class="m">−${f.deletedLines}</b></span>`;

function renderFile(f: DiffFile, i: number, expandAll: boolean): string {
  const name = fileName(f);
  const rename = f.isRename ? ` <span class="tag">renamed from ${esc(f.oldName)}</span>` : "";
  const kind = f.isNew ? '<span class="tag new">new</span>' : f.isDeleted ? '<span class="tag del">deleted</span>' : "";
  const open = expandAll || f.addedLines + f.deletedLines <= DIFF_HTML_AUTO_OPEN_LINES ? " open" : "";
  let rows = "";
  if (f.isBinary) rows = '<div class="note">Binary file</div>';
  for (const b of f.blocks) {
    rows += `<div class="hunk">${esc(b.header)}</div>`;
    for (const l of b.lines) {
      const type: string = l.type;
      const cls = type === "insert" ? "add" : type === "delete" ? "del" : "ctx";
      const n = type === "delete" ? l.oldNumber : l.newNumber;
      rows += `<div class="ln ${cls}"><span class="no">${n ?? ""}</span><span class="tx">${esc(l.content)}</span></div>`;
    }
  }
  const slash = name.lastIndexOf("/");
  const dir = slash >= 0 ? name.slice(0, slash + 1) : "";
  const base = name.slice(slash + 1);
  return `<details class="file" id="f${i}"${open}>
<summary><span class="chev">${CHEV}</span><span class="fnw"><span class="fn">${esc(base)}</span>${dir ? `<span class="dir">${esc(dir)}</span>` : ""}${kind || rename ? `<span>${kind}${rename}</span>` : ""}</span><span class="sum">${counts(f)}</span></summary>
<div class="code">${rows || '<div class="note">No textual changes</div>'}</div>
</details>`;
}

const CSS = `
:root { --bg:#fff; --fg:#1f2328; --mut:#656d76; --card:#f6f8fa; --bd:#d0d7de; --add:#e6ffec; --addn:#ccffd8; --del:#ffebe9; --deln:#ffd7d5; --hunk:#ddf4ff; --p:#1a7f37; --m:#cf222e; }
@media (prefers-color-scheme: dark) { :root { --bg:#0d1117; --fg:#e6edf3; --mut:#8b949e; --card:#161b22; --bd:#30363d; --add:#12261e; --addn:#1b4332; --del:#2d1518; --deln:#4c1d22; --hunk:#121d2f; --p:#3fb950; --m:#f85149; } }
* { box-sizing: border-box; }
body { margin:0; padding:12px max(12px, env(safe-area-inset-left)); font:15px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background:var(--bg); color:var(--fg); -webkit-text-size-adjust:100%; }
h1 { font-size:19px; line-height:1.3; margin:0 0 4px; }
h2 { font-size:12px; text-transform:uppercase; letter-spacing:.06em; color:var(--mut); margin:0 0 6px; }
.sub { font-size:13px; color:var(--mut); margin-bottom:12px; }
section { background:var(--card); border:1px solid var(--bd); border-radius:10px; padding:10px 12px; margin:0 0 10px; }
.mono { font:12px/1.4 ui-monospace, Menlo, monospace; white-space:pre-wrap; word-break:break-word; margin:0; }
.barwrap { margin:14px 0 10px; }
.bar { display:flex; border:1px solid var(--bd); border-radius:10px; overflow:hidden; background:var(--card); }
.bar button { flex:1; font:inherit; font-size:14px; padding:10px; border:0; background:transparent; color:var(--fg); display:flex; align-items:center; justify-content:center; gap:6px; }
.bar button + button { border-left:1px solid var(--bd); }
.bar button:active { background:var(--bd); }
.bar svg { width:14px; height:14px; }
.index a { display:flex; justify-content:space-between; gap:8px; padding:6px 0; border-bottom:1px solid var(--bd); color:var(--fg); text-decoration:none; font-size:13px; }
.index a:last-child { border:0; } .index a span:first-child { word-break:break-all; }
.cnt { white-space:nowrap; font:12px ui-monospace, Menlo, monospace; margin-left:auto; } .p { color:var(--p); } .m { color:var(--m); }
details.file { border:1px solid var(--bd); border-radius:10px; margin:0 0 10px; overflow:hidden; }
details.file > summary { display:flex; align-items:center; gap:10px; padding:10px 12px; background:var(--card); cursor:pointer; list-style:none; }
details.file > summary::-webkit-details-marker { display:none; }
details.file[open] > summary { border-bottom:1px solid var(--bd); }
.chev { flex:0 0 28px; height:28px; border-radius:8px; border:1px solid var(--bd); background:var(--bg); display:flex; align-items:center; justify-content:center; color:var(--mut); transition:transform .15s; }
.chev svg { width:14px; height:14px; }
details.file:not([open]) .chev { transform:rotate(-90deg); }
details.file[open] .chev { color:var(--fg); }
.fnw { flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
.fn { font:600 13px ui-monospace, Menlo, monospace; overflow-wrap:anywhere; }
.dir { font:11px ui-monospace, Menlo, monospace; color:var(--mut); overflow-wrap:anywhere; }
.sum { flex:0 0 auto; display:flex; flex-direction:column; align-items:flex-end; gap:3px; }
.tag { font-size:11px; padding:1px 6px; border-radius:10px; border:1px solid var(--bd); color:var(--mut); } .tag.new { color:var(--p); } .tag.del { color:var(--m); }
.code { overflow-x:auto; -webkit-overflow-scrolling:touch; }
.ln, .hunk { display:flex; font:12px/1.5 ui-monospace, Menlo, monospace; min-width:100%; width:max-content; }
.no { flex:0 0 38px; text-align:right; padding:0 6px; color:var(--mut); user-select:none; position:sticky; left:0; background:var(--bg); }
.tx { white-space:pre; padding:0 8px 0 6px; }
.ln.add { background:var(--add); } .ln.add .no { background:var(--addn); }
.ln.del { background:var(--del); } .ln.del .no { background:var(--deln); }
.hunk { background:var(--hunk); color:var(--mut); padding:2px 8px; white-space:pre; }
.note { padding:10px 12px; color:var(--mut); font-size:13px; }
`;

const SCRIPT = `(function () {
  var set = function (v) { document.querySelectorAll("details.file").forEach(function (d) { d.open = v; }); };
  var ex = document.getElementById("ex"), co = document.getElementById("co");
  if (ex) ex.onclick = function () { set(true); };
  if (co) co.onclick = function () { set(false); };
  document.querySelectorAll(".index a").forEach(function (a) {
    a.addEventListener("click", function () {
      var d = document.getElementById(a.getAttribute("data-t"));
      if (d) d.open = true;
    });
  });
})();`;

/**
 * Render `patch` (a `git diff` unified-diff string) into a complete HTML
 * document. Returns null for an empty patch or one over DIFF_HTML_MAX_PATCH_BYTES
 * — the caller falls back to the plain .patch attachment in both cases.
 */
export function renderDiffHtml(patch: string, meta: DiffHtmlMeta): string | null {
  if (!patch) return null;
  if (Buffer.byteLength(patch, "utf8") > DIFF_HTML_MAX_PATCH_BYTES) return null;

  let files: DiffFile[];
  try {
    files = parse(patch, { matching: "lines" });
  } catch {
    return null;
  }

  const title = `${meta.projectName} — uncommitted diff`;
  const added = files.reduce((n, f) => n + f.addedLines, 0);
  const deleted = files.reduce((n, f) => n + f.deletedLines, 0);
  const subtitle = `${files.length} file${files.length === 1 ? "" : "s"} · +${added} −${deleted}`;
  const index = files
    .map((f, i) => `<a href="#f${i}" data-t="f${i}"><span>${esc(fileName(f))}</span>${counts(f)}</a>`)
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<style>${CSS}</style>
</head>
<body>
<h1>${esc(title)}</h1>
<div class="sub">${esc(subtitle)}</div>
<section><h2>Changes</h2><div class="mono">${esc(meta.stat || "no changes")}</div></section>
${files.length ? `<section class="index"><h2>Files (${files.length})</h2>${index}</section>
<div class="barwrap"><div class="bar"><button type="button" id="ex">${EXPAND_ICON}Expand all</button><button type="button" id="co">${COLLAPSE_ICON}Collapse all</button></div></div>
${files.map((f, i) => renderFile(f, i, meta.expandAll === true)).join("\n")}` : "<p>No changes.</p>"}
<script>${SCRIPT}</script>
</body>
</html>`;
}
