# agents-budget

AI instruction files (AGENTS.md, CLAUDE.md) keep growing because agents append to them on every PR and nothing stops it. agents-budget gives each file a byte budget. Over budget, the file may not grow. Trims always pass. It is enforced when a Claude Code agent writes the file, and again in pre-commit or CI.

The rule: a change is allowed if it makes the file smaller or equal, or if the result still fits the budget.

## Claude Code hook

Add to `.claude/settings.json`:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Edit|Write|MultiEdit",
        "hooks": [
          { "type": "command", "command": "npx --yes github:sddtc/agents-budget hook", "timeout": 10 }
        ]
      }
    ]
  }
}
```

Or point at a local checkout: `node /path/to/agents-budget/src/cli.mjs hook`.

A denied write tells the agent the numbers and where the content should go instead: an existing check, a comment next to the code, or the commit message.

## CI / pre-commit

```sh
npx --yes github:sddtc/agents-budget check --base origin/main
```

Compares each instruction file in the working tree (any depth, symlinks counted once) with the same path at the base ref. Exits 1 if any file over budget grew, 2 on usage errors. In CI, make sure the base ref is fetched (for example `fetch-depth: 0`). Without `--base` it uses `origin/main` if present, else `main`.

## Raising a budget

An agent may lower a budget in `.agents-budget.json` but never raise one: the hook denies the edit, and `check` fails any PR whose budgets are higher than the base ref's (judging its files against the base budgets). Raising is a human edit of the file. In CI the PR then needs `check --allow-budget-raise`, for example in a job that runs only when a human applies a label or triggers it.

## Config

Optional `.agents-budget.json` at the repo root:

```json
{
  "budget": 8192,
  "files": { "apps/web/AGENTS.md": 4096 }
}
```

The default budget is 8192 bytes. A per-file entry (repo-relative path, `/` separators) wins. Checked files are named `AGENTS.md`, `CLAUDE.md` and `CLAUDE.local.md`.

## Limits

- The hook only sees Claude Code Edit, Write and MultiEdit calls in sessions where it is installed. It does not see Bash redirection, other agents, or humans. That is why `check` exists.
- The hook also guards `.agents-budget.json` only against Claude Code Edit and Write calls (and MultiEdit).
- The hook fails open on anything it cannot evaluate. `check` is the backstop.
- It judges size, not whether a rule is redundant.
