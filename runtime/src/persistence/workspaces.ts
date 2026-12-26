import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import path from "node:path";

export interface RepositoryPreparation {
  /** Existing repository used only to resolve the base and allocate a linked worktree. */
  repository: string;
  cwd: string;
  base: string;
  branch?: string;
  create?: boolean;
}
export interface RepositoryPin {
  repository: string;
  cwd: string;
  commonDirectory: string;
  head: string;
  branch: string;
  status: string;
  fingerprint: string;
  dedicated: boolean;
}

function git(cwd: string, args: string[]): Buffer {
  return execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", ...args],
    { cwd, timeout: 10_000, maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
}
function text(cwd: string, args: string[]): string { return git(cwd, args).toString("utf8").trimEnd(); }

/** Canonicalize existing ancestors too: a symlink alias must not create another writer scope. */
export function absolutePath(value: string): string {
  if (!path.isAbsolute(value)) throw new Error("Absolute resource path required");
  const missing: string[] = [];
  let current = path.normalize(value);
  for (;;) {
    try { return path.join(realpathSync(current), ...missing.reverse()); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const parent = path.dirname(current);
      if (parent === current) throw error;
      missing.push(path.basename(current)); current = parent;
    }
  }
}

export function allocateWorktree(input: RepositoryPreparation): void {
  const repository = absolutePath(input.repository);
  const cwd = absolutePath(input.cwd);
  if (!input.branch) throw new Error("New task worktree requires an explicit dedicated branch");
  text(repository, ["check-ref-format", "--branch", input.branch]);
  const base = text(repository, ["rev-parse", "--verify", "--end-of-options", `${input.base}^{commit}`]);
  // No checkout switch, stash, reset, hooks, network operation or cleanup.
  git(repository, ["worktree", "add", "-b", input.branch, cwd, base]);
}

export function inspectRepository(input: RepositoryPreparation, code: boolean): RepositoryPin {
  const repository = absolutePath(input.repository);
  const cwd = absolutePath(input.cwd);
  if (realpathSync(cwd) !== cwd || text(cwd, ["rev-parse", "--show-toplevel"]) !== cwd)
    throw new Error("Workspace cwd must be the canonical checkout root");
  const commonDirectory = realpathSync(text(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]));
  if (realpathSync(text(repository, ["rev-parse", "--path-format=absolute", "--git-common-dir"])) !== commonDirectory)
    throw new Error("Workspace repository identity mismatch");
  const gitDirectory = realpathSync(text(cwd, ["rev-parse", "--absolute-git-dir"]));
  const dedicated = gitDirectory !== commonDirectory;
  if (code && !dedicated) throw new Error("Code assignment requires a dedicated linked task worktree");
  const head = text(cwd, ["rev-parse", "HEAD"]);
  const base = text(repository, ["rev-parse", "--verify", "--end-of-options", `${input.base}^{commit}`]);
  if (head !== base) throw new Error("Workspace candidate HEAD mismatch");
  const branch = text(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (input.branch && branch !== input.branch) throw new Error("Workspace branch mismatch");
  const listed = text(repository, ["worktree", "list", "--porcelain", "-z"]).split("\0");
  if (!listed.includes(`worktree ${cwd}`)) throw new Error("Workspace absent from repository worktree inventory");
  const status = git(cwd, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]).toString("utf8");
  const hash = createHash("sha256").update(head).update("\0").update(branch).update("\0");
  hash.update(git(cwd, ["diff", "--cached", "--binary", "--no-ext-diff", "--no-textconv"]));
  hash.update(git(cwd, ["ls-files", "--stage", "-z"]));
  // Include actual tracked and non-ignored untracked contents, not only status/mtime.
  const files = [...new Set(git(cwd, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"])
    .toString("utf8").split("\0").filter(Boolean))].sort();
  for (const file of files) {
    hash.update("\0").update(file).update("\0");
    const full = path.join(cwd, file);
    let stat;
    try { stat = lstatSync(full); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      hash.update("deleted"); continue;
    }
    if (stat.isDirectory()) throw new Error("Submodule/directory candidate needs separate repository preparation");
    hash.update(String(stat.mode));
    if (stat.isSymbolicLink()) hash.update(readlinkSync(full));
    else if (stat.isFile()) hash.update(readFileSync(full));
    else throw new Error("Unsupported candidate file type");
  }
  return { repository, cwd, commonDirectory, head, branch, status, fingerprint: hash.digest("hex"), dedicated };
}

/** Identity of the observed checkout contents, not a claim about which tests ran. */
export function checkoutCandidate(cwd: string): string {
  const root = realpathSync(text(cwd, ["rev-parse", "--show-toplevel"]));
  return `sha256:${inspectRepository({ repository: root, cwd: root, base: "HEAD" }, false).fingerprint}`;
}

export function pinRepositories(pins: RepositoryPin[]): string {
  return createHash("sha256").update(JSON.stringify(pins)).digest("hex");
}

export function instructionPins(files: string[]): { path: string; hash: string }[] {
  return files.map(file => {
    const canonical = absolutePath(file);
    return { path: canonical, hash: createHash("sha256").update(readFileSync(canonical)).digest("hex") };
  });
}
