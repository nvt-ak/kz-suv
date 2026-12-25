import { createHmac } from "node:crypto";
import { existsSync, lstatSync, realpathSync } from "node:fs";
import path from "node:path";
import type { CheckKind, ToolAudit, ToolRisk, ToolTarget } from "../persistence/execution-audit.js";

/** Command text and arguments stay in this process; only labels, paths and keyed hashes leave it. */
export type AuditScope = { cwd: string; repoRoot?: string | undefined; salt: Buffer };

const MAX_TARGETS = 32;
const MAX_PATH = 512;
const READ_TOOLS = new Set(["read"]);
const SEARCH_TOOLS = new Set(["find", "grep", "glob", "ast_grep", "web_search"]);
const EDIT_TOOLS = new Set(["edit", "write", "ast_edit"]);
const PASSIVE_TOOLS = new Set(["ask", "todo", "wait", "learn", "manage_skill", "advise"]);
const READ_COMMANDS = new Set([
  "awk", "basename", "cat", "cd", "cmp", "column", "comm", "cut", "date", "df", "diff", "dirname", "du",
  "echo", "false", "fd", "file", "find", "grep", "head", "id", "jq", "ls", "lsof", "nl", "pgrep", "printf",
  "ps", "pwd", "readlink", "realpath", "rg", "sed", "shasum", "sleep", "sort", "stat", "strings", "tail",
  "test", "tr", "true", "uname", "uniq", "wc", "which", "whoami",
]);
const WRITE_COMMANDS = new Set([
  "chmod", "cp", "dd", "install", "ln", "mkdir", "mv", "patch", "rm", "rmdir", "rsync", "tee", "touch",
  "truncate", "unlink",
]);
const GIT_READ = new Set([
  "blame", "cat-file", "describe", "diff", "fetch", "grep", "log", "ls-files", "merge-base", "rev-parse",
  "shortlog", "show", "status",
]);
/** These change refs or the index, not the file content a check would have covered. */
const GIT_METADATA = new Set(["add", "commit", "push", "tag"]);
const CHECK_BINARIES: Record<string, CheckKind> = {
  vitest: "test", jest: "test", pytest: "test", mocha: "test",
  eslint: "lint", ruff: "lint", biome: "lint", oxlint: "lint",
  mypy: "typecheck", pyright: "typecheck", tsc: "typecheck",
};
const DEPLOY_BINARIES = new Set(["ansible-playbook", "helm", "kubectl", "terraform", "vercel", "wrangler"]);

export function findRepoRoot(cwd: string): string | undefined {
  let directory = path.resolve(cwd);
  while (true) {
    try {
      lstatSync(path.join(directory, ".git"));
      return directory;
    } catch {
      // Keep walking up.
    }
    const parent = path.dirname(directory);
    if (parent === directory) return undefined;
    directory = parent;
  }
}

function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/** Resolves symlinks through the nearest existing ancestor, so a new file is still placed correctly. */
function canonical(file: string): string {
  let head = path.resolve(file);
  const tail: string[] = [];
  while (true) {
    try {
      return path.join(realpathSync(head), ...tail);
    } catch {
      const parent = path.dirname(head);
      if (parent === head) return path.resolve(file);
      tail.unshift(path.basename(head));
      head = parent;
    }
  }
}

function keyed(scope: AuditScope, value: string): string {
  return createHmac("sha256", scope.salt).update(value).digest("hex").slice(0, 32);
}

const isUri = (value: string) => /^[a-z][a-z0-9+.-]*:\/\//i.test(value);

function target(scope: AuditScope, raw: string): ToolTarget {
  const cwd = canonical(scope.cwd);
  const file = canonical(path.resolve(scope.cwd, raw));
  const location = isInside(cwd, file)
    ? "cwd"
    : scope.repoRoot && isInside(canonical(scope.repoRoot), file)
      ? "repo"
      : "outside";
  const relative = path.relative(cwd, file) || ".";
  const hidden = location === "outside" || relative.length > MAX_PATH || /[\u0000-\u001f\u007f]/.test(relative);
  return {
    path: hidden ? `hidden:${keyed(scope, file)}` : relative,
    location,
    existed: existsSync(file),
  };
}

function editPaths(args: Record<string, unknown>): string[] {
  const found: string[] = [];
  if (typeof args.path === "string") found.push(args.path);
  if (typeof args.input === "string")
    for (const match of args.input.matchAll(
      /^(?:@@\u200b?:open[ \t]+|\*\*\* (?:Add|Update|Delete) File:[ \t]*|\*\*\* Move to:[ \t]*)(.+?)[ \t]*\r?$/gm,
    ))
      found.push(match[1]!);
  return [...new Set(found)];
}

type Segment = { words: string[]; before: string; writesFile: boolean };

/** Splits a command on unquoted operators; undefined when the syntax is beyond this heuristic. */
function segments(command: string): Segment[] | undefined {
  const result: Segment[] = [];
  let words: string[] = [];
  let word = "";
  let open = false;
  let quote = "";
  let before = "";
  let writesFile = false;
  const endWord = () => {
    if (open) words.push(word);
    word = "";
    open = false;
  };
  const endSegment = (operator: string) => {
    endWord();
    if (words.length) {
      result.push({ words, before, writesFile });
      before = operator;
    } else if (operator && operator !== "\n") before = operator;
    words = [];
    writesFile = false;
  };
  for (let index = 0; index < command.length; index++) {
    const char = command[index]!;
    const next = command[index + 1];
    if (quote) {
      if (char === quote) quote = "";
      else if (quote === '"' && (char === "`" || (char === "$" && next === "("))) return undefined;
      else if (quote === '"' && char === "\\" && next !== undefined) word += command[++index];
      else word += char;
    } else if (char === "'" || char === '"') {
      quote = char;
      open = true;
    } else if (char === "\\") {
      if (next === undefined) return undefined;
      index++;
      if (next !== "\n") {
        word += next;
        open = true;
      }
    } else if (char === "`" || char === "(" || char === ")" || (char === "$" && next === "(")) return undefined;
    else if (char === "#" && !open) {
      while (index + 1 < command.length && command[index + 1] !== "\n") index++;
    } else if (char === "<" && next === "<") return undefined;
    else if (char === ">" || (char === "&" && next === ">")) {
      if (/^\d+$/.test(word)) {
        word = "";
        open = false;
      }
      endWord();
      const redirect = /^&?>{1,2}\|?[ \t]*(&\d+|&-|[^\s;&|<>]+)?/.exec(command.slice(index))!;
      if (!redirect[1]) return undefined;
      if (!/^(?:&|\/dev\/|\/tmp\/|\/private\/tmp\/)/.test(redirect[1])) writesFile = true;
      index += redirect[0].length - 1;
    } else if (char === ";" || char === "\n" || char === "|" || char === "&") {
      const operator = (char === "|" || char === "&") && next === char ? char + char : char;
      index += operator.length - 1;
      endSegment(operator);
    } else if (/\s/.test(char)) endWord();
    else {
      word += char;
      open = true;
    }
  }
  if (quote) return undefined;
  endSegment("");
  // A trailing operator (`cmd &`) leaves the last command without an observable exit code.
  if (before === "&" || before === "|") result.push({ words: [], before, writesFile: false });
  return result;
}

type Command = { effect: ToolAudit["effect"]; check?: CheckKind; risks: ToolRisk[] };

function scriptCheck(name: string | undefined): CheckKind | undefined {
  if (!name) return undefined;
  if (/^(test|tests)(:|$)/.test(name)) return "test";
  if (/^(typecheck|type-check|check-types)(:|$)/.test(name)) return "typecheck";
  if (/^lint(:|$)/.test(name)) return "lint";
  if (/^build(:|$)/.test(name)) return "build";
  return undefined;
}

function classifyCommand(input: string[]): Command {
  const words = [...input];
  while (words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0]!)) words.shift();
  if (words[0] === "sudo" || words[0] === "command" || words[0] === "time" || words[0] === "nohup") words.shift();
  if (words[0] === "timeout") words.splice(0, 2);
  if (words[0] === "npx" || words[0] === "bunx") {
    words.shift();
    while (words[0]?.startsWith("-")) words.shift();
  }
  if (!words.length) return { effect: "none", risks: [] };
  const name = path.basename(words[0]!);
  const rest = words.slice(1);
  const has = (...flags: string[]) => rest.some((word) => flags.includes(word));
  const unknown: Command = { effect: "unknown", risks: [] };

  if (["npm", "pnpm", "yarn", "bun"].includes(name)) {
    const verb = rest.find((word) => !word.startsWith("-"));
    if (verb === "publish") return { effect: "none", risks: ["deploy"] };
    const script = verb === "run" || verb === "run-script" ? rest[rest.indexOf(verb) + 1] : verb;
    const check = scriptCheck(script);
    if (check) return { effect: "none", check, risks: [] };
    return script && /(^|:)(deploy|release|publish)(:|$)/.test(script) ? { effect: "unknown", risks: ["deploy"] } : unknown;
  }
  if (name === "cargo" || name === "go") {
    const checks: Record<string, CheckKind> = { test: "test", build: "build", check: "typecheck", clippy: "lint", vet: "lint" };
    const verb = rest[0] ?? "";
    const check = Object.hasOwn(checks, verb) ? checks[verb] : undefined;
    return check ? { effect: "none", check, risks: [] } : unknown;
  }
  const check = Object.hasOwn(CHECK_BINARIES, name) ? CHECK_BINARIES[name] : undefined;
  if (check) {
    if (has("--fix", "--write", "--update", "-u")) return { effect: "write", risks: [] };
    if (has("--version", "--help", "-v", "-h", "list")) return { effect: "none", risks: [] };
    return { effect: "none", check, risks: [] };
  }
  if (name === "git") {
    let index = 0;
    while (rest[index]?.startsWith("-")) index += rest[index] === "-C" || rest[index] === "-c" ? 2 : 1;
    const verb = rest[index] ?? "";
    if (verb === "push") return { effect: "none", risks: ["git_push"] };
    if (GIT_READ.has(verb) || GIT_METADATA.has(verb)) return { effect: "none", risks: [] };
    const discards =
      (verb === "reset" && has("--hard")) || verb === "clean" || verb === "restore" ||
      (verb === "checkout" && has("--", ".", "-f", "--force")) ||
      (verb === "branch" && has("-D")) || (verb === "stash" && has("drop", "clear"));
    if (discards) return { effect: verb === "branch" ? "none" : "write", risks: ["destructive"] };
    if (["checkout", "switch", "merge", "rebase", "pull", "stash", "reset", "apply", "cherry-pick", "revert"].includes(verb))
      return { effect: "write", risks: [] };
    return unknown;
  }
  if (DEPLOY_BINARIES.has(name)) {
    const changes = has("apply", "delete", "deploy", "destroy", "install", "upgrade", "rollout") || name === "ansible-playbook";
    return { effect: "unknown", risks: changes ? ["deploy"] : [] };
  }
  if (name === "docker" && has("push")) return { effect: "none", risks: ["deploy"] };
  if (name === "find" || name === "fd") {
    if (has("-delete")) return { effect: "write", risks: ["destructive"] };
    if (has("-exec", "-execdir", "-ok", "-x", "-X", "--exec", "--exec-batch")) return unknown;
  }
  if (name === "sed" && rest.some((word) => /^(-[a-zA-Z]*i|--in-place)/.test(word))) return { effect: "write", risks: [] };
  if (name === "awk" && rest.some((word) => />|system\s*\(/.test(word))) return unknown;
  if (READ_COMMANDS.has(name)) return { effect: "none", risks: [] };
  if (WRITE_COMMANDS.has(name)) {
    const destructive = name === "rm" || name === "rmdir" || name === "unlink" || name === "truncate" || name === "dd";
    return { effect: "write", risks: destructive ? ["destructive"] : [] };
  }
  return unknown;
}

const RELOCATING_FLAG =
  /^(?:-C|-w|--(?:prefix|dir|cwd|root|rootDir|filter|workspace|workspaces|manifest-path|package|project-directory))(?:=|$)/;
const ELSEWHERE = /(?:^|=)[/~]|(?:^|[/=])\.\.(?:\/|$)|\$/;

/** The one directory every check ran in; undefined when the command leaves that open. */
function checkDirectory(parts: Segment[], commands: Command[], start: string): string | undefined {
  let directory = start;
  let moved = false;
  let found: string | undefined;
  for (const [index, { words }] of parts.entries()) {
    if (commands[index]!.check) {
      // Unless everything is chained with &&, a failed or skipped cd leaves the check elsewhere.
      if (moved && !parts.slice(1, index + 1).every((part) => part.before === "&&")) return undefined;
      if (words.some((word) => RELOCATING_FLAG.test(word) || ELSEWHERE.test(word))) return undefined;
      if (found !== undefined && found !== directory) return undefined;
      found = directory;
    } else if (words.some((word) => word === "cd" || word === "pushd" || word === "popd")) {
      if (words[0] !== "cd" || words.length !== 2 || /^[-~]|[$*?[{]/.test(words[1]!)) return undefined;
      directory = path.resolve(directory, words[1]!);
      moved = true;
    }
  }
  return found;
}

function classifyShell(
  command: string, scope: AuditScope, start: string,
): Pick<ToolAudit, "effect" | "checks" | "checkScope" | "conclusive" | "risks"> {
  const parts = segments(command);
  if (!parts) return { effect: "unknown" };
  const commands = parts.map((part) => {
    const classified = classifyCommand(part.words);
    return part.writesFile && classified.effect === "none" ? { ...classified, effect: "write" as const } : classified;
  });
  const effects = commands.map((item) => item.effect);
  const checks = [...new Set(commands.flatMap((item) => (item.check ? [item.check] : [])))];
  const risks = [...new Set(commands.flatMap((item) => item.risks))];
  const firstCheck = commands.findIndex((item) => item.check);
  // The call's exit code speaks for a check only if every later command is chained with &&,
  // and nothing before it could have skipped it with ||.
  const conclusive =
    firstCheck >= 0 &&
    parts.every((part, index) => (index > firstCheck ? part.before === "&&" : part.before !== "||"));
  const directory = checkDirectory(parts, commands, start);
  const ranIn = directory === undefined ? undefined : target(scope, directory);
  return {
    effect: effects.includes("write") ? "write" : effects.includes("unknown") ? "unknown" : "none",
    ...(checks.length ? { checks, conclusive } : {}),
    ...(ranIn ? { checkScope: { path: ranIn.path, location: ranIn.location } } : {}),
    ...(risks.length ? { risks } : {}),
  };
}

export function classifyToolCall(toolName: string, args: unknown, scope: AuditScope): ToolAudit {
  const record = args && typeof args === "object" ? (args as Record<string, unknown>) : {};
  // `i` is a free-text intent label; it varies between otherwise identical calls.
  const { i: _intent, ...identity } = record;
  const fingerprint = keyed(scope, JSON.stringify([toolName, identity]));
  if (toolName === "bash")
    return typeof record.command === "string"
      ? {
          action: "shell",
          ...classifyShell(record.command, scope, path.resolve(scope.cwd, typeof record.cwd === "string" ? record.cwd : ".")),
          fingerprint,
        }
      : { action: "shell", effect: "unknown", fingerprint };
  if (READ_TOOLS.has(toolName)) {
    const raw = typeof record.path === "string" ? record.path : "";
    const file = raw.replace(/(?::(?:raw|-?\d[\d,+-]*))+$/, "");
    return {
      action: "read", effect: "none", fingerprint,
      ...(file && !isUri(file) ? { targets: [target(scope, file)] } : {}),
    };
  }
  if (SEARCH_TOOLS.has(toolName)) return { action: "search", effect: "none", fingerprint };
  if (EDIT_TOOLS.has(toolName)) {
    const paths = editPaths(record);
    const files = paths.filter((file) => !isUri(file));
    // Writing only to internal URIs (local://, agent://) does not touch the workspace.
    if (paths.length && !files.length) return { action: "other", effect: "none", fingerprint };
    return {
      action: "edit", effect: "write", fingerprint,
      ...(files.length ? { targets: files.slice(0, MAX_TARGETS).map((file) => target(scope, file)) } : {}),
      ...(files.length > MAX_TARGETS ? { targetsTruncated: true } : {}),
    };
  }
  return { action: "other", effect: PASSIVE_TOOLS.has(toolName) ? "none" : "unknown", fingerprint };
}

/** Adds what only the result shows: the exit code, and whether the command had actually finished. */
export function completeToolAudit(audit: ToolAudit, result: unknown): ToolAudit {
  if (audit.action !== "shell" || !result || typeof result !== "object") return audit;
  const details = "details" in result ? result.details : undefined;
  const job = details && typeof details === "object" && "async" in details ? details.async : undefined;
  if (job && typeof job === "object" && "state" in job && job.state === "running")
    return { ...audit, background: true };
  const last: unknown = "content" in result && Array.isArray(result.content) ? result.content.at(-1) : undefined;
  const code =
    last && typeof last === "object" && "text" in last && typeof last.text === "string"
      ? /(?:\[exit code (\d{1,3})\]|\(no output, exit code (\d{1,3})\))\s*$/.exec(last.text.slice(-200))
      : null;
  return code ? { ...audit, exitCode: Number(code[1] ?? code[2]) } : audit;
}
