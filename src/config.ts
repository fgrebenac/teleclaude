import { mkdirSync, existsSync, chmodSync, statSync, readFileSync } from "fs";
import { log } from "./log.js";
import { join } from "path";
import { homedir } from "os";
import { writeJsonAtomic, readJsonTolerant } from "./fs-util.js";
import { normalizeRouteName } from "./commands.js";

export interface Config {
  /** Legacy single-owner field. Kept for back-compat; merged into the authorized set. */
  ownerTelegramId: number;
  /** All Telegram user IDs allowed to use the bot (you, your partner, …). */
  ownerTelegramIds?: number[];
  showUsageStats: boolean;
  defaults: {
    /** Minutes of no reply + no active tool before the bot pings you with a force-stop. */
    stallAlertMinutes: number;
    /** DM owners when a quota bucket reaches this % (once per reset window). 0 disables. */
    quotaAlertPercent: number;
    /**
     * Spawn sessions with `--strict-mcp-config`, so a topic loads only our
     * channel server. `--mcp-config` is *additive*, so without this every topic
     * also inherits whatever MCP servers you have configured globally — which
     * makes a topic's tool surface depend on unrelated installs, adds auth and
     * elicitation surfaces nobody can answer from a phone, and can introduce a
     * new-server consent prompt that the spawn's timed-Enter sequence doesn't
     * expect. Set false if you deliberately want a global MCP server usable
     * from Telegram. Default true.
     */
    strictMcpConfig?: boolean;
    /**
     * Defer SCHEDULED runs (never interactive messages) while the 5h quota
     * bucket is at or above this %. 0 or unset disables. A gated job is pushed
     * 15 min at a time and its delivery attempts are never consumed; runs
     * resume automatically once utilization drops below the threshold.
     */
    schedulePauseAtPercent?: number;
    /**
     * After a session's first finished turn, ask Claude Code to name it from
     * the conversation (a bare `/rename`), so Telegram sessions show up in
     * `/sessions` and the terminal `/resume` picker by topic instead of as
     * `<dir>-<2hex>`. Skipped for sessions that already have a name. Default true.
     */
    autoNameSessions?: boolean;
    /**
     * Minutes a single tool may run before the soft "⚠️ … may be stuck" notice.
     * 0 turns the notice off. Default 2. (tool-watchdog.ts)
     */
    toolWarnMinutes?: number;
    /**
     * Minutes a single tool may run before the hard "🚨 still running" alert
     * with Cancel turn / Force stop buttons. 0 turns it off — a tool that
     * truly hangs then goes unreported. Default 5.
     */
    toolAlertMinutes?: number;
  };
}

export interface Project {
  name: string;
  path: string;
  /** Telegram chat (group) the topic lives in. Topic IDs are only unique within a chat. */
  chatId?: number;
  topicId: number;
  createdAt: string;
}

/** Every Telegram user ID allowed to talk to the bot (legacy + list, de-duped). */
export function authorizedIds(config: Config): number[] {
  const ids = new Set<number>();
  if (config.ownerTelegramId) ids.add(config.ownerTelegramId);
  for (const id of config.ownerTelegramIds ?? []) if (id) ids.add(id);
  return [...ids];
}

export interface ProjectsFile {
  projects: Project[];
}

const DEFAULT_CONFIG: Config = {
  ownerTelegramId: 0,
  showUsageStats: true,
  defaults: { stallAlertMinutes: 5, quotaAlertPercent: 90, strictMcpConfig: true },
};

export function ensureDir(dir: string): void {
  // 0700: ~/.teleclaude holds the bot token and all state — no other local
  // user's business. Tighten an existing looser dir too (pre-hardening
  // installs created it 0755), best-effort.
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  } else {
    try { chmodSync(dir, 0o700); } catch { /* not ours to fix */ }
  }
}

function defaultDir(): string {
  return join(homedir(), ".teleclaude");
}

// --- In-memory caches ---
//
// Keyed by file stat (mtime + size), not "loaded once": both files are meant to
// be hand-editable, and a forever-cache silently ignored edits — worse, the next
// saveProjects() wrote the stale copy back over them. Found live 2026-11-09: a
// project folder renamed Nutrition → Fitness with projects.json updated to
// match, yet every spawn kept using the old (deleted) path and exited at once.
// A stat per load is microseconds; config/projects are tiny.

interface Cached<T> { value: T; stamp: string }
const configCache = new Map<string, Cached<Config>>();
const projectsCache = new Map<string, Cached<ProjectsFile>>();

/**
 * Re-read after an EXTERNAL change. Unlike readJsonTolerant this never renames
 * the file: a hand edit saved mid-way (or a torn write) must not turn into an
 * empty project list that the next save then persists. Undefined = keep the
 * previous value.
 */
function rereadJson(file: string): any | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf-8"));
  } catch (err) {
    log(`[config] ${file} changed but doesn't parse (${err instanceof Error ? err.message : err}) — keeping the previous version`);
    return undefined;
  }
}

/** "" for a missing file, so creating it later also invalidates. */
function fileStamp(file: string): string {
  try {
    const st = statSync(file);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return "";
  }
}

export function loadConfig(dir?: string): Config {
  const d = dir ?? defaultDir();
  const file = join(d, "config.json");
  const stamp = fileStamp(file);
  const cached = configCache.get(d);
  if (cached && cached.stamp === stamp) return cached.value;

  if (!stamp) {
    const fresh = { ...DEFAULT_CONFIG, defaults: { ...DEFAULT_CONFIG.defaults } };
    configCache.set(d, { value: fresh, stamp });
    return fresh;
  }
  const loaded = cached ? rereadJson(file) : (readJsonTolerant(file, "config") ?? {});
  if (loaded === undefined) {
    configCache.set(d, { value: cached!.value, stamp });
    return cached!.value;
  }
  const config = {
    ...DEFAULT_CONFIG,
    ...loaded,
    defaults: { ...DEFAULT_CONFIG.defaults, ...loaded.defaults },
  };
  configCache.set(d, { value: config, stamp: fileStamp(file) });
  return config;
}

export function saveConfig(config: Config, dir?: string): void {
  const d = dir ?? defaultDir();
  ensureDir(d);
  const file = join(d, "config.json");
  writeJsonAtomic(file, config);
  configCache.set(d, { value: config, stamp: fileStamp(file) });
}

export function loadProjects(dir?: string): ProjectsFile {
  const d = dir ?? defaultDir();
  const file = join(d, "projects.json");
  const stamp = fileStamp(file);
  const cached = projectsCache.get(d);
  if (cached && cached.stamp === stamp) return cached.value;

  let data: ProjectsFile;
  if (!stamp && cached) {
    // Vanished after we had it: keep what we know rather than letting the
    // next save persist an empty list.
    log(`[config] ${file} disappeared — keeping the previous project list`);
    projectsCache.set(d, { value: cached.value, stamp });
    return cached.value;
  } else if (!stamp) {
    data = { projects: [] };
  } else {
    const raw = cached ? rereadJson(file) : (readJsonTolerant(file, "config") ?? { projects: [] });
    if (raw === undefined || (cached && !Array.isArray(raw.projects))) {
      projectsCache.set(d, { value: cached!.value, stamp });
      return cached!.value;
    }
    data = raw;
    if (!Array.isArray(data.projects)) data.projects = [];
  }
  projectsCache.set(d, { value: data, stamp: fileStamp(file) });
  // An external edit (not our own save, which refreshes the stamp) — the
  // command menu lists project names, so let it resync.
  if (cached) {
    log(`[config] projects.json changed on disk — reloaded`);
    try { projectsChangedHook?.(); } catch { /* listener must not break loading */ }
  }
  return data;
}

/**
 * Notified after any project add/remove/backfill. Lets the daemon refresh
 * Telegram's command menu (which lists projects) without every call site having
 * to remember to do it.
 */
let projectsChangedHook: (() => void) | undefined;

export function onProjectsChanged(hook: () => void): void {
  projectsChangedHook = hook;
}

export function saveProjects(projects: ProjectsFile, dir?: string): void {
  const d = dir ?? defaultDir();
  ensureDir(d);
  const file = join(d, "projects.json");
  writeJsonAtomic(file, projects);
  projectsCache.set(d, { value: projects, stamp: fileStamp(file) });
  try { projectsChangedHook?.(); } catch { /* a listener must not break persistence */ }
}

export function addProject(project: Project, dir?: string): void {
  const data = loadProjects(dir);
  data.projects.push(project);
  saveProjects(data, dir);
}

/** Remove a project by name within a chat (so the same name can exist in different groups). */
export function removeProject(chatId: number, name: string, dir?: string): void {
  const data = loadProjects(dir);
  data.projects = data.projects.filter((p) => !(p.name === name && projectInChat(p, chatId)));
  saveProjects(data, dir);
}

/** True if a project belongs to the given chat (legacy projects with no chatId match any). */
function projectInChat(p: Project, chatId: number): boolean {
  return p.chatId === chatId || p.chatId === undefined;
}

/**
 * Resolve a project by its (chat, topic) pair. Topic IDs are only unique within a
 * chat, so both are required. Falls back to a chatId-less legacy project with the
 * same topic id (pre-migration self-heal).
 */
export function getProject(chatId: number, topicId: number, dir?: string): Project | undefined {
  const data = loadProjects(dir);
  return data.projects.find((p) => p.topicId === topicId && p.chatId === chatId)
    ?? data.projects.find((p) => p.topicId === topicId && p.chatId === undefined);
}

/** Find a project by name within a chat. */
export function getProjectByName(chatId: number, name: string, dir?: string): Project | undefined {
  const data = loadProjects(dir);
  return data.projects.find((p) => p.name === name && projectInChat(p, chatId));
}

/**
 * A project whose name collides with `name` once folded to a command name
 * ("Garden-Web" vs "garden_web", "Café" vs "Cafe"). Such a pair is
 * indistinguishable to `/<project>` routing and can only appear once in
 * Telegram's command menu, so creation should refuse it.
 */
export function findRouteCollision(name: string, dir?: string): Project | undefined {
  const wanted = normalizeRouteName(name);
  return loadProjects(dir).projects.find((p) => p.name !== name && normalizeRouteName(p.name) === wanted);
}

/** All projects registered in a chat (group). */
export function getProjectsForChat(chatId: number, dir?: string): Project[] {
  const data = loadProjects(dir);
  return data.projects.filter((p) => projectInChat(p, chatId));
}

/**
 * Self-heal a legacy project that has no chatId: the first time a message is
 * resolved for its topic, stamp the chat so it auto-spawns on boot and the
 * `getProject` legacy fallback can eventually be removed. No-op if already set.
 * Returns true if a project was healed.
 */
export function backfillProjectChat(chatId: number, topicId: number, dir?: string): boolean {
  const data = loadProjects(dir);
  const p = data.projects.find((x) => x.topicId === topicId && x.chatId === undefined);
  if (!p) return false;
  p.chatId = chatId;
  saveProjects(data, dir);
  return true;
}

/** Clear caches (for testing). */
export function clearConfigCache(): void {
  configCache.clear();
  projectsCache.clear();
  projectsChangedHook = undefined;
}
