import { readFileSync } from "fs";
import { join } from "path";
import { homedir } from "os";

/**
 * Project-scoped MCP servers (`.mcp.json`) for a spawned topic.
 *
 * Topics run with `--strict-mcp-config` so they don't inherit every globally
 * configured MCP server (see processes.ts). But strict mode also drops the
 * project's own `.mcp.json` — a server the user deliberately configured *for
 * that project* (Nutrition's `opengym`, 2026-11-09) showed Connected in
 * `claude mcp list` yet was missing from the Telegram session.
 *
 * So the project's servers are copied into the generated `--mcp-config` file —
 * but only the ones Claude Code itself would load: approved via
 * `enableAllProjectMcpServers` or listed in `enabledMcpjsonServers`, and not
 * in `disabledMcpjsonServers`. Servers passed via `--mcp-config` skip Claude
 * Code's approval dialog, so without this gate a freshly cloned repo's
 * `.mcp.json` would launch its commands unvetted.
 */

export interface McpApproval {
  enableAll: boolean;
  enabled: Set<string>;
  disabled: Set<string>;
}

/** Read a JSON object without ever touching the file (no corrupt-renaming). */
function readJsonObject(path: string): Record<string, unknown> | undefined {
  try {
    const v = JSON.parse(readFileSync(path, "utf8"));
    return v && typeof v === "object" && !Array.isArray(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

/** Fold one settings-like object's approval fields into `acc`. */
export function mergeApproval(acc: McpApproval, src: Record<string, unknown> | undefined): McpApproval {
  if (!src) return acc;
  if (src.enableAllProjectMcpServers === true) acc.enableAll = true;
  for (const n of strings(src.enabledMcpjsonServers)) acc.enabled.add(n);
  for (const n of strings(src.disabledMcpjsonServers)) acc.disabled.add(n);
  return acc;
}

export function isApproved(name: string, a: McpApproval): boolean {
  if (a.disabled.has(name)) return false;
  return a.enableAll || a.enabled.has(name);
}

/**
 * Pure selection: the approved servers from a parsed `.mcp.json`, minus any
 * name in `reserved` (our own channel server must never be overridden).
 */
export function selectProjectServers(
  mcpJson: Record<string, unknown> | undefined,
  approval: McpApproval,
  reserved: Iterable<string> = [],
): Record<string, unknown> {
  const servers = mcpJson?.mcpServers;
  if (!servers || typeof servers !== "object" || Array.isArray(servers)) return {};
  const skip = new Set(reserved);
  const out: Record<string, unknown> = {};
  for (const [name, cfg] of Object.entries(servers as Record<string, unknown>)) {
    if (skip.has(name) || !cfg || typeof cfg !== "object") continue;
    if (isApproved(name, approval)) out[name] = cfg;
  }
  return out;
}

/**
 * MCP servers for `dir` (the spawn cwd) that Claude Code would load for this
 * project on its own:
 *
 *  - **local scope** — `claude mcp add`'s default, stored in `~/.claude.json`
 *    under `projects[dir].mcpServers`. Private to the user and added by them
 *    for exactly this project, so Claude Code loads them with no approval
 *    step. Strict mode used to drop these too (Trader's `ibkr`, 2026-12-04).
 *  - **project scope** — the approved servers from `.mcp.json`. Approval is
 *    read from the places Claude Code records it: the project's
 *    `.claude/settings.local.json` and `.claude/settings.json`, the user's
 *    `~/.claude/settings.json`, and the per-project entry in `~/.claude.json`.
 *
 * Local wins a name clash, matching Claude Code's local > project precedence.
 * User-scope (global) servers stay out — keeping them out is what strict mode
 * is for.
 */
export function approvedProjectMcpServers(
  dir: string,
  reserved: Iterable<string> = [],
  home: string = homedir(),
): Record<string, unknown> {
  const claudeJson = readJsonObject(join(home, ".claude.json"));
  const projects = claudeJson?.projects as Record<string, Record<string, unknown>> | undefined;
  const projectEntry = projects?.[dir];

  let fromMcpJson: Record<string, unknown> = {};
  const mcpJson = readJsonObject(join(dir, ".mcp.json"));
  if (mcpJson) {
    const approval: McpApproval = { enableAll: false, enabled: new Set(), disabled: new Set() };
    mergeApproval(approval, readJsonObject(join(dir, ".claude", "settings.local.json")));
    mergeApproval(approval, readJsonObject(join(dir, ".claude", "settings.json")));
    mergeApproval(approval, readJsonObject(join(home, ".claude", "settings.json")));
    mergeApproval(approval, projectEntry);
    fromMcpJson = selectProjectServers(mcpJson, approval, reserved);
  }
  return { ...fromMcpJson, ...selectLocalServers(projectEntry, reserved) };
}

/** Local-scope servers from a `~/.claude.json` project entry, minus `reserved`. */
export function selectLocalServers(
  projectEntry: Record<string, unknown> | undefined,
  reserved: Iterable<string> = [],
): Record<string, unknown> {
  const servers = projectEntry?.mcpServers;
  if (!servers || typeof servers !== "object" || Array.isArray(servers)) return {};
  const skip = new Set(reserved);
  const out: Record<string, unknown> = {};
  for (const [name, cfg] of Object.entries(servers as Record<string, unknown>)) {
    if (skip.has(name) || !cfg || typeof cfg !== "object") continue;
    out[name] = cfg;
  }
  return out;
}
