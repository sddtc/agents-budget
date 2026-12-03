import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeRepo, hook, write } from "../test-support/helpers.mjs";

const big = "x".repeat(150);

test("Write that grows an over-budget AGENTS.md is denied with guidance", () => {
  const dir = makeRepo({ "AGENTS.md": big });
  const r = hook(dir, { tool_name: "Write", tool_input: { file_path: path.join(dir, "AGENTS.md"), content: big + "more" } });
  assert.equal(r.code, 0);
  const out = JSON.parse(r.out).hookSpecificOutput;
  assert.equal(out.hookEventName, "PreToolUse");
  assert.equal(out.permissionDecision, "deny");
  assert.match(out.permissionDecisionReason, /budget of 100/);
  assert.match(out.permissionDecisionReason, /growth 4 bytes/);
  assert.match(out.permissionDecisionReason, /commit message/);
  assert.match(out.permissionDecisionReason, /comment/);
});

test("Edit that trims an over-budget file passes silently", () => {
  const dir = makeRepo({ "AGENTS.md": big });
  const r = hook(dir, { tool_name: "Edit", tool_input: { file_path: path.join(dir, "AGENTS.md"), old_string: "xxxx", new_string: "" } });
  assert.deepEqual([r.code, r.out], [0, ""]);
});

test("Write under budget passes silently", () => {
  const dir = makeRepo({});
  const r = hook(dir, { tool_name: "Write", tool_input: { file_path: path.join(dir, "AGENTS.md"), content: "small" } });
  assert.deepEqual([r.code, r.out], [0, ""]);
});

test("symlinked CLAUDE.md is judged as its target AGENTS.md", () => {
  const dir = makeRepo({ "AGENTS.md": big }, { files: { "AGENTS.md": 100 }, budget: 100000 });
  fs.symlinkSync("AGENTS.md", path.join(dir, "CLAUDE.md"));
  const r = hook(dir, { tool_name: "Edit", tool_input: { file_path: path.join(dir, "CLAUDE.md"), old_string: "x", new_string: "xy" } });
  const reason = JSON.parse(r.out).hookSpecificOutput.permissionDecisionReason;
  assert.match(reason, /^AGENTS\.md /);
  assert.match(reason, /budget of 100/);
});

test("non-instruction file is ignored", () => {
  const dir = makeRepo({});
  const r = hook(dir, { tool_name: "Write", tool_input: { file_path: path.join(dir, "README.md"), content: big } });
  assert.deepEqual([r.code, r.out], [0, ""]);
});

test("nested AGENTS.md uses its per-file budget", () => {
  const dir = makeRepo({}, { budget: 100000, files: { "apps/x/AGENTS.md": 10 } });
  const file = path.join(dir, "apps/x/AGENTS.md");
  write(dir, "apps/x/AGENTS.md", "12345");
  const deny = hook(dir, { tool_name: "Write", tool_input: { file_path: file, content: "x".repeat(11) } });
  assert.match(JSON.parse(deny.out).hookSpecificOutput.permissionDecisionReason, /apps\/x\/AGENTS\.md/);
  const ok = hook(dir, { tool_name: "Write", tool_input: { file_path: file, content: "x".repeat(10) } });
  assert.equal(ok.out, "");
});

test("malformed stdin exits 0 with no output", () => {
  const r = hook(makeRepo({}), "{not json");
  assert.deepEqual([r.code, r.out], [0, ""]);
});

test("Edit whose old_string is not found fails open", () => {
  const dir = makeRepo({ "AGENTS.md": big });
  const r = hook(dir, { tool_name: "Edit", tool_input: { file_path: path.join(dir, "AGENTS.md"), old_string: "nope", new_string: "y".repeat(500) } });
  assert.deepEqual([r.code, r.out], [0, ""]);
});

test("multi-byte content is counted in bytes", () => {
  const dir = makeRepo({});
  const r = hook(dir, { tool_name: "Write", tool_input: { file_path: path.join(dir, "AGENTS.md"), content: "é".repeat(51) } });
  assert.equal(JSON.parse(r.out).hookSpecificOutput.permissionDecision, "deny");
});

const cfgEdit = (dir, old_string, new_string) =>
  hook(dir, { tool_name: "Edit", tool_input: { file_path: path.join(dir, ".agents-budget.json"), old_string, new_string } });
const reasonOf = (r) => JSON.parse(r.out).hookSpecificOutput;

test("Edit raising the top-level budget is denied with the raise message", () => {
  const dir = makeRepo({}, { budget: 100 });
  const out = reasonOf(cfgEdit(dir, '"budget":100', '"budget":200'));
  assert.equal(out.permissionDecision, "deny");
  assert.match(out.permissionDecisionReason, /human decision/);
  assert.match(out.permissionDecisionReason, /100 -> 200/);
});

test("Edit raising one file entry is denied", () => {
  const dir = makeRepo({}, { budget: 100, files: { "a/AGENTS.md": 50 } });
  const out = reasonOf(cfgEdit(dir, ":50", ":60"));
  assert.match(out.permissionDecisionReason, /a\/AGENTS\.md: 50 -> 60/);
});

test("Edit lowering a budget passes silently", () => {
  const dir = makeRepo({}, { budget: 100 });
  const r = cfgEdit(dir, '"budget":100', '"budget":50');
  assert.deepEqual([r.code, r.out], [0, ""]);
});

test("Write creating a config above the default is denied", () => {
  const dir = makeRepo({}, null);
  const r = hook(dir, { tool_name: "Write", tool_input: { file_path: path.join(dir, ".agents-budget.json"), content: '{"budget":9000}' } });
  assert.equal(reasonOf(r).permissionDecision, "deny");
});

test("Write creating a config at or below the default passes silently", () => {
  const dir = makeRepo({}, null);
  const r = hook(dir, { tool_name: "Write", tool_input: { file_path: path.join(dir, ".agents-budget.json"), content: '{"budget":8192}' } });
  assert.deepEqual([r.code, r.out], [0, ""]);
});

test("config edit producing invalid JSON fails open", () => {
  const dir = makeRepo({}, { budget: 100 });
  const r = cfgEdit(dir, '"budget":100', '"budget":');
  assert.deepEqual([r.code, r.out], [0, ""]);
});
