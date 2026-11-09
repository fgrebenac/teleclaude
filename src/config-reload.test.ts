import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, unlinkSync, utimesSync, readdirSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { loadProjects, saveProjects, addProject, loadConfig, clearConfigCache, onProjectsChanged } from "./config.js";

// Bump mtime explicitly: two writes inside one ms with equal size would share a stamp.
function writeExternally(file: string, value: unknown, bump: number) {
  writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
  const t = Date.now() / 1000 + bump;
  utimesSync(file, t, t);
}

describe("config/projects cache picks up external edits", () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "tc-reload-"));
    file = join(dir, "projects.json");
    clearConfigCache();
    saveProjects({ projects: [{ name: "Nutrition", path: "/p/Nutrition", topicId: 1, chatId: 9, createdAt: "x" }] }, dir);
  });
  afterEach(() => { onProjectsChanged(() => {}); rmSync(dir, { recursive: true, force: true }); });

  it("reloads a hand-edited projects.json and fires the change hook", () => {
    let fired = 0;
    onProjectsChanged(() => { fired++; });
    expect(loadProjects(dir).projects[0].path).toBe("/p/Nutrition");
    writeExternally(file, { projects: [{ name: "Fitness", path: "/p/Fitness", topicId: 1, chatId: 9, createdAt: "x" }] }, 5);
    expect(loadProjects(dir).projects[0].path).toBe("/p/Fitness");
    expect(fired).toBe(1);
  });

  it("a later save builds on the edited file, not a stale copy", () => {
    loadProjects(dir);
    writeExternally(file, { projects: [{ name: "Fitness", path: "/p/Fitness", topicId: 1, chatId: 9, createdAt: "x" }] }, 5);
    addProject({ name: "Other", path: "/p/o", topicId: 2, chatId: 9, createdAt: "y" }, dir);
    const onDisk = JSON.parse(readFileSync(file, "utf-8"));
    expect(onDisk.projects.map((p: { name: string }) => p.name)).toEqual(["Fitness", "Other"]);
  });

  it("an unparseable external edit keeps the previous list and leaves the file alone", () => {
    loadProjects(dir);
    writeExternally(file, "{ half-saved", 5);
    expect(loadProjects(dir).projects[0].name).toBe("Nutrition");
    expect(readFileSync(file, "utf-8")).toBe("{ half-saved");
    expect(readdirSync(dir).some((f) => f.includes("corrupt"))).toBe(false);
  });

  it("a vanished file keeps the previous list", () => {
    loadProjects(dir);
    unlinkSync(file);
    expect(loadProjects(dir).projects[0].name).toBe("Nutrition");
  });

  it("config.json edits are picked up too", () => {
    const cfg = join(dir, "config.json");
    writeExternally(cfg, { defaults: { stallAlertMinutes: 7 } }, 1);
    expect(loadConfig(dir).defaults?.stallAlertMinutes).toBe(7);
    writeExternally(cfg, { defaults: { stallAlertMinutes: 9 } }, 5);
    expect(loadConfig(dir).defaults?.stallAlertMinutes).toBe(9);
  });
});
