#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  isInstructionFile, judge, applyEdit, denyMessage, resolveBudget,
  budgetRaises, budgetRaiseMessage, CONFIG_FILE_NAME,
} from "./core.mjs";

const USAGE = `agents-budget: keep AGENTS.md and CLAUDE.md from growing.

Usage:
  agents-budget hook                 Claude Code PreToolUse hook (JSON on stdin)
  agents-budget check [--base <ref>] [--allow-budget-raise]
                                     Compare working tree to a base ref (default origin/main, else main).
                                     A budget raised vs the base fails unless --allow-budget-raise.
  agents-budget --help

Config: <repo>/.agents-budget.json  { "budget": 8192, "files": { "path/AGENTS.md": 4096 } }
`;

const bytes = (s) => Buffer.byteLength(s, "utf8");

function findRepoRoot(dir) {
  let d = dir;
  for (;;) {
    if (fs.existsSync(path.join(d, ".git"))) return d;
    const up = path.dirname(d);
    if (up === d) return null;
    d = up;
  }
}

function loadConfig(root) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, ".agents-budget.json"), "utf8"));
  } catch {
    return {};
  }
}

function runHook() {
  try {
    const input = JSON.parse(fs.readFileSync(0, "utf8"));
    const target = input?.tool_input?.file_path;
    if (typeof target !== "string") return;
    const abs = path.resolve(input.cwd ?? process.cwd(), target);
    let real = abs;
    try { real = fs.realpathSync(abs); } catch {}
    const isConfig = (p) => path.basename(p) === CONFIG_FILE_NAME;
    if (isConfig(abs) || isConfig(real)) return guardConfig(input, real);
    if (!isInstructionFile(abs) && !isInstructionFile(real)) return;
    let current = "";
    try { current = fs.readFileSync(real, "utf8"); } catch (e) {
      if (e.code !== "ENOENT") return;
    }
    const next = applyEdit(current, input.tool_name, input.tool_input);
    if (next === null) return;
    const root = findRepoRoot(path.dirname(real)) ?? path.dirname(real);
    const rel = path.relative(root, real).split(path.sep).join("/");
    const budget = resolveBudget(loadConfig(root), rel);
    const verdict = judge({ before: bytes(current), after: bytes(next), budget });
    if (verdict.kind !== "deny") return;
    deny(denyMessage(verdict, rel));
  } catch {
    // fail open
  }
}

function deny(reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: reason,
    },
  }));
}

function guardConfig(input, real) {
  let current = "";
  try { current = fs.readFileSync(real, "utf8"); } catch (e) {
    if (e.code !== "ENOENT") return;
  }
  const next = applyEdit(current, input.tool_name, input.tool_input);
  if (next === null) return;
  let before, after;
  try {
    before = current === "" ? {} : JSON.parse(current);
    after = JSON.parse(next);
  } catch { return; }
  const raises = budgetRaises(before, after);
  if (raises.length > 0) deny(budgetRaiseMessage(raises));
}

const git = (cwd, ...args) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

function usageError(msg) {
  process.stderr.write(`agents-budget: ${msg}\n`);
  process.exit(2);
}

function runCheck(argv) {
  let base = null;
  let allowRaise = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--allow-budget-raise") allowRaise = true;
    else if (argv[i] === "--base") {
      base = argv[++i];
      if (!base) usageError("--base needs a ref");
    } else usageError(`unknown argument ${argv[i]}`);
  }
  let root;
  try {
    root = fs.realpathSync(git(process.cwd(), "rev-parse", "--show-toplevel").trim());
  } catch {
    usageError("not inside a git repository");
  }
  const resolves = (ref) => {
    try { git(root, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`); return true; } catch { return false; }
  };
  if (base === null) base = resolves("origin/main") ? "origin/main" : "main";
  if (!resolves(base)) usageError(`unknown base ref ${base}`);

  const listed = git(root, "ls-files", "-co", "--exclude-standard", "-z").split("\0").filter(Boolean);
  const seen = new Set();
  const workingConfig = loadConfig(root);
  let baseConfig = {};
  try { baseConfig = JSON.parse(git(root, "show", `${base}:${CONFIG_FILE_NAME}`)); } catch {}
  let failed = false;
  for (const r of budgetRaises(baseConfig, workingConfig)) {
    console.log(`raised ${r.key} ${r.before} -> ${r.after} bytes`);
    if (!allowRaise) failed = true;
  }
  const config = allowRaise ? workingConfig : baseConfig;
  for (const file of listed) {
    if (!isInstructionFile(file)) continue;
    let real;
    try { real = fs.realpathSync(path.join(root, file)); } catch { continue; }
    if (seen.has(real)) continue;
    seen.add(real);
    let after;
    try {
      if (!fs.statSync(real).isFile()) continue;
      after = fs.statSync(real).size;
    } catch { continue; }
    const rel = path.relative(root, real).split(path.sep).join("/");
    let before = 0;
    try { before = Number(git(root, "cat-file", "-s", `${base}:${rel}`).trim()); } catch {}
    const budget = resolveBudget(config, rel);
    const verdict = judge({ before, after, budget });
    const growth = after - before;
    const sign = growth >= 0 ? "+" : "";
    const status = verdict.kind === "deny" ? "over" : "ok";
    console.log(`${status.padEnd(4)} ${rel} ${after}/${budget} bytes (${sign}${growth})`);
    if (verdict.kind === "deny") {
      failed = true;
      console.log(denyMessage(verdict, rel));
    }
  }
  process.exit(failed ? 1 : 0);
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === "hook") runHook();
else if (cmd === "check") runCheck(rest);
else if (cmd === undefined || cmd === "--help" || cmd === "-h") process.stdout.write(USAGE);
else { process.stderr.write(USAGE); process.exit(2); }
