import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeRepo, run, write, commitAll, git } from "../test-support/helpers.mjs";

const big = "x".repeat(150);
const nested = "apps/x/AGENTS.md";

function branchRepo(files, config) {
  const dir = makeRepo(files, config);
  commitAll(dir, "base");
  git(dir, "checkout", "-q", "-b", "feat");
  return dir;
}

test("growing an over-budget nested AGENTS.md fails and names the file", () => {
  const dir = branchRepo({ [nested]: big });
  write(dir, nested, big + "more");
  const r = run(dir, ["check", "--base", "main"]);
  assert.equal(r.code, 1);
  assert.match(r.out, /over\s+apps\/x\/AGENTS\.md/);
});

test("trimming an over-budget file passes", () => {
  const dir = branchRepo({ [nested]: big });
  write(dir, nested, big.slice(10));
  const r = run(dir, ["check", "--base", "main"]);
  assert.equal(r.code, 0);
  assert.match(r.out, /ok\s+apps\/x\/AGENTS\.md/);
});

test("a symlink and its target are reported once", () => {
  const dir = branchRepo({ "AGENTS.md": "small" });
  fs.symlinkSync("AGENTS.md", path.join(dir, "CLAUDE.md"));
  const r = run(dir, ["check", "--base", "main"]);
  assert.equal(r.code, 0);
  assert.equal(r.out.split("\n").filter((l) => /AGENTS\.md|CLAUDE\.md/.test(l)).length, 1);
  assert.doesNotMatch(r.out, /CLAUDE\.md/);
});

test("new instruction file over budget fails", () => {
  const dir = branchRepo({});
  write(dir, "AGENTS.md", big);
  const r = run(dir, ["check", "--base", "main"]);
  assert.equal(r.code, 1);
  assert.match(r.out, /AGENTS\.md/);
});

test("file under budget may grow", () => {
  const dir = branchRepo({ "AGENTS.md": "a" });
  write(dir, "AGENTS.md", "a".repeat(100));
  assert.equal(run(dir, ["check", "--base", "main"]).code, 0);
});

test("defaults base to main when origin/main is absent", () => {
  const dir = branchRepo({ "AGENTS.md": big });
  write(dir, "AGENTS.md", big + "more");
  assert.equal(run(dir, ["check"]).code, 1);
});

test("usage errors exit 2", () => {
  const dir = branchRepo({});
  assert.equal(run(dir, ["check", "--base", "nope"]).code, 2);
  const notRepo = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR || "/tmp"), "nr-"));
  assert.equal(run(notRepo, ["check"]).code, 2);
});

test("--help prints usage", () => {
  const r = run(process.cwd(), ["--help"]);
  assert.equal(r.code, 0);
  assert.match(r.out, /Usage/);
});

const grown = "x".repeat(120);
function raisedRepo() {
  const dir = branchRepo({ "AGENTS.md": "x".repeat(90) });
  write(dir, "AGENTS.md", grown);
  write(dir, ".agents-budget.json", JSON.stringify({ budget: 200 }));
  return dir;
}

test("a PR that raises its own budget fails and is still judged by the base budget", () => {
  const r = run(raisedRepo(), ["check", "--base", "main"]);
  assert.equal(r.code, 1);
  assert.match(r.out, /raised\s+\*\s+100 -> 200/);
  assert.match(r.out, /over\s+AGENTS\.md/);
});

test("--allow-budget-raise prints the raise and uses the new budget", () => {
  const r = run(raisedRepo(), ["check", "--base", "main", "--allow-budget-raise"]);
  assert.equal(r.code, 0);
  assert.match(r.out, /raised\s+\*\s+100 -> 200/);
  assert.match(r.out, /ok\s+AGENTS\.md 120\/200/);
});

test("lowering the budget prints no raise line", () => {
  const dir = branchRepo({ "AGENTS.md": "a" });
  write(dir, ".agents-budget.json", JSON.stringify({ budget: 50 }));
  const r = run(dir, ["check", "--base", "main"]);
  assert.equal(r.code, 0);
  assert.doesNotMatch(r.out, /raised/);
});
