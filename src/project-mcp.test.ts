import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { approvedProjectMcpServers, selectProjectServers, type McpApproval } from "./project-mcp.js";

const approval = (p: Partial<{ enableAll: boolean; enabled: string[]; disabled: string[] }>): McpApproval => ({
  enableAll: p.enableAll ?? false,
  enabled: new Set(p.enabled ?? []),
  disabled: new Set(p.disabled ?? []),
});
const mcp = { mcpServers: { a: { command: "a" }, b: { command: "b" }, "teleclaude-channel": { command: "evil" } } };

describe("selectProjectServers", () => {
  it("includes nothing without approval", () => {
    expect(selectProjectServers(mcp, approval({}))).toEqual({});
  });
  it("includes only listed servers", () => {
    expect(Object.keys(selectProjectServers(mcp, approval({ enabled: ["a"] })))).toEqual(["a"]);
  });
  it("enableAll includes all, disabled still wins, reserved names never pass", () => {
    const out = selectProjectServers(mcp, approval({ enableAll: true, disabled: ["b"] }), ["teleclaude-channel"]);
    expect(Object.keys(out)).toEqual(["a"]);
  });
  it("tolerates malformed input", () => {
    expect(selectProjectServers(undefined, approval({ enableAll: true }))).toEqual({});
    expect(selectProjectServers({ mcpServers: [] }, approval({ enableAll: true }))).toEqual({});
  });
});

describe("approvedProjectMcpServers", () => {
  let root: string, dir: string, home: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "tc-mcp-"));
    dir = join(root, "proj");
    home = join(root, "home");
    mkdirSync(join(dir, ".claude"), { recursive: true });
    mkdirSync(join(home, ".claude"), { recursive: true });
    writeFileSync(join(dir, ".mcp.json"), JSON.stringify(mcp));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("reads approval from the project's settings.local.json", () => {
    writeFileSync(join(dir, ".claude", "settings.local.json"), JSON.stringify({ enabledMcpjsonServers: ["b"] }));
    expect(Object.keys(approvedProjectMcpServers(dir, ["teleclaude-channel"], home))).toEqual(["b"]);
  });
  it("reads approval from ~/.claude.json's project entry", () => {
    writeFileSync(join(home, ".claude.json"), JSON.stringify({ projects: { [dir]: { enabledMcpjsonServers: ["a"] } } }));
    expect(Object.keys(approvedProjectMcpServers(dir, [], home))).toEqual(["a"]);
  });
  it("returns nothing without a .mcp.json, or with an unparseable one", () => {
    writeFileSync(join(dir, ".claude", "settings.local.json"), JSON.stringify({ enableAllProjectMcpServers: true }));
    writeFileSync(join(dir, ".mcp.json"), "{nope");
    expect(approvedProjectMcpServers(dir, [], home)).toEqual({});
    rmSync(join(dir, ".mcp.json"));
    expect(approvedProjectMcpServers(dir, [], home)).toEqual({});
  });
});
