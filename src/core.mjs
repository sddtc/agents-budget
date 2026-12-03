export const INSTRUCTION_FILE_NAMES = ["AGENTS.md", "CLAUDE.md", "CLAUDE.local.md"];
export const DEFAULT_BUDGET = 8192;

export function isInstructionFile(path) {
  const base = String(path).split(/[\\/]/).pop();
  return INSTRUCTION_FILE_NAMES.includes(base);
}

export function judge({ before, after, budget }) {
  if (after <= before || after <= budget) return { kind: "allow" };
  return { kind: "deny", before, after, budget, growth: after - before };
}

function replaceOnce(text, oldString, newString, all) {
  if (typeof oldString !== "string" || typeof newString !== "string") return null;
  if (oldString === "" || !text.includes(oldString)) return null;
  if (all) return text.split(oldString).join(newString);
  const i = text.indexOf(oldString);
  return text.slice(0, i) + newString + text.slice(i + oldString.length);
}

export function applyEdit(current, toolName, toolInput) {
  try {
    const input = toolInput ?? {};
    if (toolName === "Write") {
      return typeof input.content === "string" ? input.content : null;
    }
    if (toolName !== "Edit" && toolName !== "MultiEdit") return null;
    const edits = Array.isArray(input.edits) ? input.edits : [input];
    let text = current;
    for (const e of edits) {
      text = replaceOnce(text, e?.old_string, e?.new_string, e?.replace_all === true);
      if (text === null) return null;
    }
    return text;
  } catch {
    return null;
  }
}

export function resolveBudget(config, repoRelativePath) {
  const perFile = config?.files?.[repoRelativePath];
  if (typeof perFile === "number") return perFile;
  if (typeof config?.budget === "number") return config.budget;
  return DEFAULT_BUDGET;
}

export function denyMessage(verdict, displayPath) {
  return [
    `${displayPath} is over its byte budget and may not grow.`,
    `After this write it would be ${verdict.after} bytes against a budget of ${verdict.budget} (net growth ${verdict.growth} bytes).`,
    `Do not add this text here. Put it where it belongs instead:`,
    `1. If a test, lint rule, type, or script already enforces it, do not write it down in this file.`,
    `2. If it only concerns one file or module, put it in a comment next to that code.`,
    `3. History, incidents, and the reasoning behind a change belong in the commit message, not here.`,
    `4. If it truly must live in this file, first delete or shorten text that a check already covers, so the file does not grow.`,
    `Edits that shrink the file are always allowed.`,
  ].join("\n");
}

export const CONFIG_FILE_NAME = ".agents-budget.json";

export function budgetRaises(beforeConfig, afterConfig) {
  const keys = new Set([
    ...Object.keys(beforeConfig?.files ?? {}),
    ...Object.keys(afterConfig?.files ?? {}),
  ]);
  const raises = [];
  const topBefore = typeof beforeConfig?.budget === "number" ? beforeConfig.budget : DEFAULT_BUDGET;
  const topAfter = typeof afterConfig?.budget === "number" ? afterConfig.budget : DEFAULT_BUDGET;
  if (topAfter > topBefore) raises.push({ key: "*", before: topBefore, after: topAfter });
  for (const key of keys) {
    const before = resolveBudget(beforeConfig, key);
    const after = resolveBudget(afterConfig, key);
    if (after > before) raises.push({ key, before, after });
  }
  return raises;
}

export function budgetRaiseMessage(raises) {
  return [
    `Budgets in ${CONFIG_FILE_NAME} can only be lowered by an agent. Raising one is a human decision.`,
    `This change raises:`,
    ...raises.map((r) => `- ${r.key === "*" ? "budget (default for all files)" : r.key}: ${r.before} -> ${r.after} bytes`),
    `Make the content fit instead: move it to one of the four destinations listed when a write is denied for growing an over-budget file (an existing check, a comment next to the code, the commit message, or trimming text a check already covers).`,
    `If the content truly needs a bigger budget, ask the user to change ${CONFIG_FILE_NAME} themselves.`,
  ].join("\n");
}
