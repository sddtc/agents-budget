import test from "node:test";
import assert from "node:assert/strict";
import { judge, applyEdit, resolveBudget, isInstructionFile, budgetRaises } from "../src/core.mjs";

test("after == budget is allowed from below", () => {
  assert.equal(judge({ before: 0, after: 100, budget: 100 }).kind, "allow");
});
test("crossing the budget from below is denied with growth", () => {
  assert.deepEqual(judge({ before: 90, after: 101, budget: 100 }),
    { kind: "deny", before: 90, after: 101, budget: 100, growth: 11 });
});
test("unchanged size while over budget is allowed", () => {
  assert.equal(judge({ before: 500, after: 500, budget: 100 }).kind, "allow");
});
test("trim while over budget is allowed", () => {
  assert.equal(judge({ before: 500, after: 499, budget: 100 }).kind, "allow");
});
test("new file over budget is denied", () => {
  assert.equal(judge({ before: 0, after: 101, budget: 100 }).kind, "deny");
});

test("applyEdit handles Write, Edit, replace_all, MultiEdit and failures", () => {
  assert.equal(applyEdit("a", "Write", { content: "zz" }), "zz");
  assert.equal(applyEdit("a b a", "Edit", { old_string: "a", new_string: "$&" }), "$& b a");
  assert.equal(applyEdit("a b a", "Edit", { old_string: "a", new_string: "x", replace_all: true }), "x b x");
  assert.equal(applyEdit("a b", "MultiEdit", { edits: [{ old_string: "a", new_string: "b" }, { old_string: "b b", new_string: "c" }] }), "c");
  assert.equal(applyEdit("a", "Edit", { old_string: "q", new_string: "x" }), null);
  assert.equal(applyEdit("a", "Bash", {}), null);
  assert.equal(applyEdit("a", "Edit", undefined), null);
});

test("resolveBudget: per-file beats global beats default", () => {
  assert.equal(resolveBudget({ budget: 5, files: { "a/AGENTS.md": 9 } }, "a/AGENTS.md"), 9);
  assert.equal(resolveBudget({ budget: 5 }, "AGENTS.md"), 5);
  assert.equal(resolveBudget({}, "AGENTS.md"), 8192);
});

test("isInstructionFile by basename", () => {
  assert.ok(isInstructionFile("/x/y/CLAUDE.local.md"));
  assert.ok(!isInstructionFile("/x/README.md"));
});

test("budgetRaises reports only increases, per effective budget", () => {
  assert.deepEqual(budgetRaises({ budget: 100 }, { budget: 200 }), [{ key: "*", before: 100, after: 200 }]);
  assert.deepEqual(budgetRaises({}, { budget: 9000 }), [{ key: "*", before: 8192, after: 9000 }]);
  assert.deepEqual(budgetRaises({ files: { "a/AGENTS.md": 10 } }, { files: { "a/AGENTS.md": 20 } }),
    [{ key: "a/AGENTS.md", before: 10, after: 20 }]);
  assert.deepEqual(budgetRaises({ budget: 200, files: { "a": 100 } }, { budget: 100, files: { "a": 100 } }), []);
  assert.deepEqual(budgetRaises({ budget: 100 }, { budget: 100 }), []);
});

test("removing a per-file entry lower than the top-level budget is a raise", () => {
  assert.deepEqual(
    budgetRaises({ budget: 1000, files: { "a/AGENTS.md": 10 } }, { budget: 1000 }),
    [{ key: "a/AGENTS.md", before: 10, after: 1000 }]);
});
