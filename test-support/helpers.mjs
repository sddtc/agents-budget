import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const CLI = fileURLToPath(new URL("../src/cli.mjs", import.meta.url));

export function git(cwd, ...args) {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" });
}

export function makeRepo(files = {}, config = { budget: 100 }) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ab-")));
  git(dir, "init", "-q", "-b", "main");
  if (config) write(dir, ".agents-budget.json", JSON.stringify(config));
  for (const [f, c] of Object.entries(files)) write(dir, f, c);
  return dir;
}

export function write(dir, file, content) {
  const p = path.join(dir, file);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

export function commitAll(dir, msg = "c") {
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", msg);
}

export function run(dir, args, input) {
  const r = spawnSync("node", [CLI, ...args], { cwd: dir, input, encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

export const hook = (dir, payload) =>
  run(dir, ["hook"], typeof payload === "string" ? payload : JSON.stringify({ cwd: dir, ...payload }));
