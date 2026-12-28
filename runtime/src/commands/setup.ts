import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  fchmodSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

export type SetupOptions = {
  scope: "project" | "global";
  projectDir: string;
  home: string;
  dataDir: string;
};
export type SetupPlan = { files: string[]; apply(): void };
type Snapshot = { bytes: Buffer; mode: number } | null;
type RecordEntry = {
  path: string;
  existed: boolean;
  mode: number | null;
  originalHash: string | null;
  installedHash: string;
  block: string;
  backupHash: string | null;
};
type Manifest = {
  version: 1;
  scope: SetupOptions["scope"];
  dataDir: string;
  records: RecordEntry[];
};
type Change = {
  path: string;
  before: Snapshot;
  after: Snapshot;
  exclusive?: boolean;
};
const hash = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
const digest = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

function paths(options: SetupOptions) {
  if (options.scope !== "project" && options.scope !== "global")
    throw new Error("Invalid setup scope");
  const project = path.resolve(options.projectDir),
    home = path.resolve(options.home);
  return options.scope === "project"
    ? {
        targets: [
          path.join(project, "AGENTS.md"),
          path.join(project, "CLAUDE.md"),
        ],
        manifest: path.join(project, ".kz-suv-setup.json"),
      }
    : {
        targets: [
          path.join(home, ".agents", "AGENTS.md"),
          path.join(home, ".claude", "CLAUDE.md"),
        ],
        manifest: path.join(home, ".agents", ".kz-suv-setup.json"),
      };
}
function stat(file: string) {
  try {
    return lstatSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
function checkParents(file: string) {
  let dir = path.dirname(file);
  while (true) {
    const info = stat(dir);
    if (info && (!info.isDirectory() || info.isSymbolicLink()))
      throw new Error(`Unsafe parent directory: ${dir}`);
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
}
function snapshot(file: string): Snapshot {
  checkParents(file);
  const info = stat(file);
  if (!info) return null;
  if (!info.isFile() || info.isSymbolicLink())
    throw new Error(`Unsafe nonregular file: ${file}`);
  return { bytes: readFileSync(file), mode: info.mode & 0o7777 };
}
function same(a: Snapshot, b: Snapshot) {
  return a === null
    ? b === null
    : b !== null && a.mode === b.mode && a.bytes.equals(b.bytes);
}
function guidance(dataDir: string) {
  return previousRoutingGuidance(dataDir).replace(
    "Do not substitute an internal subagent tool.",
    "Do not substitute an internal subagent tool. Interface distinction: herdr-app is not the separate herdr CLI. Do not load or apply that CLI's skill or its HERDR_ENV=1 prerequisite to herdr-app. An unset HERDR_ENV does not establish that the caller is outside Herdr or that App discovery/control is unavailable. Establish the intended session and verify binding, ownership and capability through the authorized herdr-app workflow; never inspect an arbitrary focused session or infer authority from an environment marker.",
  );
}
function previousRoutingGuidance(dataDir: string) {
  return previousSlpGuidance(dataDir).replace(
    "Gate B — Before delegated work,",
    `Delegation routing — A Human task grant that authorizes child assignments includes launch/reuse and coordination within its recorded limits; do not ask the Human or Operator to launch each Peer again. Follow the target project's selected interface. In the kz-suv repository, use herdr-app for SLP orchestration: resolve the intended session and owned target, validate capability, prepare the isolated worktree, launch/reuse the Peer, deliver the approved brief once and collect its acknowledgment. Do not substitute an internal subagent tool. Missing operator authentication for an optional IPC route does not by itself block an independently authorized herdr-app route. If the task explicitly requires a provision gateway, preserve that requirement; never bypass it to evade permissions. Escalate only the specific missing authority, capability or binding after permitted discovery, not routine launch work already covered by the grant.

Provision identity — task.provision is a separate authenticated operation that creates a fresh task and subsequently registers its coordinator. An existing intake/task ID cannot be reused as the fresh provision task ID; duplicate task IDs are rejected atomically. Do not require an existing intake to become verified or have a coordinator before provision. For an uncertain prior provision or delivery, reconcile its receipt and idempotency identity before any new attempt. Delivery receipt is not Peer acknowledgment.

Gate B — Before delegated work,`,
  );
}
function previousSlpGuidance(dataDir: string) {
  return legacyGuidance(dataDir).replace(
    "\n<!-- kz-suv:end -->",
    `

### SLP task startup (every task, including a new task in the same session)
These instructions are operating policy, not a runtime permission sandbox or a grant of authority. Human owns the objective, reserved decisions and final acceptance; Lead owns the brief, integration and technical acceptance; Peer owns assigned investigation, implementation or independent review. Supervisor does not replace independent Peer review.

Before task actions, confirm the repository root and assigned cwd. Read the target project's applicable instructions, SLP policy, task record and current revision. In the kz-suv repository, read HC_OCHESTRATOR.md and its authoritative linked policies, docs/plans/brief-orchestration.md, and runtime/docs/agent-workflow.md from that repository root. These are repository-relative references, not paths relative to this installed instruction file. Outside that repository, use the target project's authoritative policy; if required policy or revision is unavailable, report the gap and stop only actions that depend on it. Never assume a global installation supplies those files.

Preflight: use the data directory above explicitly with kz-suv status --data-dir <data-directory>; inspect relevant capability/flag evidence without changing flags or printing credentials. Process ready is not dispatch-ready. Intake registration, observed telemetry and instruction loading do not establish authorization or SLP compliance.

Gate A — Before execution, record the Human request/provenance, outcome, scope/exclusions, task/revision (or explicitly unknown), owner/integration Lead, resource bounds, acceptance criteria, review obligation, reserved actions and fallback. Derive facts from available context; ask only for missing authority or a material Human decision. Do not invent approval, worker-launch authority or permission for Main implementation. When authorization is missing, stop the dependent action rather than silently changing scope or route.

Gate B — Before delegated work, validate the authorized orchestration interface and intended live target, capability, cwd/permissions and required isolated worktree. Establish worker readiness, deliver once and obtain task/scope/revision acknowledgment. Follow the applicable routing policy; do not substitute another delegation tool or retry an uncertain delivery. Missing capability blocks its dependent action, not unrelated authorized read-only work.

Gate C — Declare a proportionate review plan before work. Pin the candidate, retain actual scoped check results, obtain independent Peer review when required, and have the named Lead adjudicate findings. Author self-report or Supervisor review is not independent Peer review. Keep worker completion, passing checks, Lead technical acceptance and Human acceptance distinct; missing evidence stays pending.
<!-- kz-suv:end -->`,
  );
}
function legacyGuidance(dataDir: string) {
  return `<!-- kz-suv:start -->\n## kz-suv workflow\nSummary: Inspect evidence using the read-only kz-suv MCP tools and respect human authority.\n\nData directory: ${JSON.stringify(dataDir)}\n\nUse get_task_evidence, then get_task_evidence_details for relevant details. Keep task, revision, and execution identities distinct. Never fabricate evidence: unknown is not absent. Respect author and member authority; never approve or accept your own work. Continue an existing session only with KZ_SUV_OMP_CONTINUATION=1, operator authorization, and an observed source session epoch. Do not restart services or change credentials on your own.\n<!-- kz-suv:end -->\n`;
}
function parseManifest(
  bytes: Buffer,
  options: SetupOptions,
  targets: string[],
): Manifest {
  let value: Manifest;
  try {
    value = JSON.parse(bytes.toString("utf8")) as Manifest;
  } catch {
    throw new Error("Invalid setup manifest");
  }
  if (
    !value ||
    value.version !== 1 ||
    value.scope !== options.scope ||
    typeof value.dataDir !== "string" ||
    !Array.isArray(value.records) ||
    value.records.length !== targets.length
  )
    throw new Error("Invalid setup manifest");
  for (let i = 0; i < targets.length; i++) {
    const r = value.records[i];
    if (
      !r ||
      r.path !== targets[i] ||
      typeof r.existed !== "boolean" ||
      !digest(r.installedHash) ||
      typeof r.block !== "string" ||
      ![
        guidance(value.dataDir),
        previousRoutingGuidance(value.dataDir),
        previousSlpGuidance(value.dataDir),
        legacyGuidance(value.dataDir),
      ].some((block) => r.block === block || r.block === `\n${block}`) ||
      (r.existed
        ? !Number.isInteger(r.mode) ||
          (r.mode as number) < 0 ||
          (r.mode as number) > 0o7777 ||
          !digest(r.originalHash) ||
          r.backupHash !== r.originalHash
        : r.mode !== null || r.originalHash !== null || r.backupHash !== null)
    )
      throw new Error("Invalid setup manifest record");
  }
  return value;
}
function atomic(file: string, value: Snapshot, exclusive = false) {
  if (value === null) {
    unlinkSync(file);
    return;
  }
  if (exclusive) {
    const fd = openSync(file, "wx", value.mode);
    try {
      writeFileSync(fd, value.bytes);
      fchmodSync(fd, value.mode);
      closeSync(fd);
    } catch (error) {
      try {
        closeSync(fd);
      } catch {}
      unlinkSync(file);
      throw error;
    }
    return;
  }
  const temp = path.join(
    path.dirname(file),
    `.${path.basename(file)}.${randomBytes(12).toString("hex")}.tmp`,
  );
  try {
    writeFileSync(temp, value.bytes, { flag: "wx", mode: value.mode });
    chmodSync(temp, value.mode);
    renameSync(temp, file);
  } finally {
    try {
      unlinkSync(temp);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  }
}
function plan(changes: Change[], watched: Map<string, Snapshot>): SetupPlan {
  return {
    files: changes.map((c) => c.path),
    apply() {
      for (const [file, before] of watched)
        if (!same(snapshot(file), before))
          throw new Error(`File changed after confirmation: ${file}`);
      const createdDirs: string[] = [],
        applied: Change[] = [];
      try {
        for (const change of changes) {
          const missing: string[] = [];
          let dir = path.dirname(change.path);
          while (!stat(dir)) {
            missing.push(dir);
            dir = path.dirname(dir);
          }
          for (const item of missing.reverse()) {
            mkdirSync(item, { mode: 0o700 });
            createdDirs.push(item);
          }
          checkParents(change.path);
          atomic(change.path, change.after, change.exclusive);
          applied.push(change);
        }
      } catch (error) {
        const failures: unknown[] = [];
        for (const change of applied.reverse())
          try {
            atomic(change.path, change.before);
          } catch (e) {
            failures.push(e);
          }
        for (const dir of createdDirs.reverse())
          try {
            rmdirSync(dir);
          } catch (e) {
            failures.push(e);
          }
        if (failures.length)
          throw new AggregateError(
            [error, ...failures],
            "Setup failed and rollback was incomplete",
          );
        throw error;
      }
    },
  };
}
export function planSetup(options: SetupOptions): SetupPlan {
  const { targets, manifest } = paths(options),
    watched = new Map<string, Snapshot>();
  const get = (file: string) => {
    const value = snapshot(file);
    watched.set(file, value);
    return value;
  };
  const existing = get(manifest);
  if (existing) {
    if ((existing.mode & 0o077) !== 0)
      throw new Error("Setup manifest must be owner-only");
    const saved = parseManifest(existing.bytes, options, targets);
    if (saved.dataDir !== options.dataDir)
      throw new Error("Data directory changed; uninstall first");
    const changes: Change[] = [];
    for (const r of saved.records) {
      const current = get(r.path),
        backup = get(`${r.path}.bak`);
      if (
        !current ||
        hash(current.bytes) !== r.installedHash ||
        (r.existed
          ? !backup || hash(backup.bytes) !== r.backupHash
          : backup !== null)
      )
        throw new Error("Existing installation has changed; uninstall first");
      const block = `${r.block.startsWith("\n") ? "\n" : ""}${guidance(options.dataDir)}`;
      if (r.block === block) continue;
      const previous = Buffer.from(r.block),
        index = current.bytes.lastIndexOf(previous);
      if (index < 0)
        throw new Error("Installed block missing; uninstall first");
      const bytes = Buffer.concat([
        current.bytes.subarray(0, index),
        Buffer.from(block),
        current.bytes.subarray(index + previous.length),
      ]);
      changes.push({
        path: r.path,
        before: current,
        after: { bytes, mode: current.mode },
      });
      r.block = block;
      r.installedHash = hash(bytes);
    }
    if (changes.length)
      changes.push({
        path: manifest,
        before: existing,
        after: {
          bytes: Buffer.from(`${JSON.stringify(saved, null, 2)}\n`),
          mode: existing.mode,
        },
      });
    return plan(changes, watched);
  }
  const changes: Change[] = [],
    records: RecordEntry[] = [];
  for (const target of targets) {
    const before = get(target),
      backupPath = `${target}.bak`,
      backup = get(backupPath);
    if (backup) throw new Error(`Backup already exists: ${backupPath}`);
    if (
      before &&
      (before.bytes.includes(Buffer.from("<!-- kz-suv:start -->")) ||
        before.bytes.includes(Buffer.from("<!-- kz-suv:end -->")))
    )
      throw new Error(`Existing kz-suv block: ${target}`);
    const block = `${before && before.bytes.length > 0 && before.bytes[before.bytes.length - 1] !== 10 ? "\n" : ""}${guidance(options.dataDir)}`;
    const installed = Buffer.concat([
      before?.bytes ?? Buffer.alloc(0),
      Buffer.from(block),
    ]);
    if (before)
      changes.push({
        path: backupPath,
        before: null,
        after: before,
        exclusive: true,
      });
    changes.push({
      path: target,
      before,
      after: { bytes: installed, mode: before?.mode ?? 0o644 },
    });
    records.push({
      path: target,
      existed: !!before,
      mode: before?.mode ?? null,
      originalHash: before ? hash(before.bytes) : null,
      installedHash: hash(installed),
      block,
      backupHash: before ? hash(before.bytes) : null,
    });
  }
  const data: Manifest = {
    version: 1,
    scope: options.scope,
    dataDir: options.dataDir,
    records,
  };
  changes.push({
    path: manifest,
    before: null,
    after: {
      bytes: Buffer.from(`${JSON.stringify(data, null, 2)}\n`),
      mode: 0o600,
    },
    exclusive: true,
  });
  return plan(changes, watched);
}
export function planUninstall(options: SetupOptions): SetupPlan {
  const { targets, manifest } = paths(options),
    watched = new Map<string, Snapshot>();
  const get = (file: string) => {
    const value = snapshot(file);
    watched.set(file, value);
    return value;
  };
  const savedFile = get(manifest);
  if (!savedFile) return plan([], watched);
  if ((savedFile.mode & 0o077) !== 0)
    throw new Error("Setup manifest must be owner-only");
  const saved = parseManifest(savedFile.bytes, options, targets),
    changes: Change[] = [];
  for (const r of saved.records) {
    const current = get(r.path),
      backupPath = `${r.path}.bak`,
      backup = get(backupPath);
    if (!current) throw new Error(`Installed file missing: ${r.path}`);
    if (
      r.existed &&
      (!backup || hash(backup.bytes) !== r.backupHash || backup.mode !== r.mode)
    )
      throw new Error(`Backup changed or missing: ${backupPath}`);
    if (
      hash(current.bytes) === r.installedHash &&
      (r.existed || current.mode === 0o644)
    ) {
      changes.push({
        path: r.path,
        before: current,
        after:
          r.existed && backup
            ? { bytes: backup.bytes, mode: current.mode }
            : null,
      });
      if (r.existed)
        changes.push({ path: backupPath, before: backup, after: null });
    } else {
      const block = Buffer.from(r.block),
        index = current.bytes.indexOf(block);
      const start = Buffer.from("<!-- kz-suv:start -->"),
        end = Buffer.from("<!-- kz-suv:end -->");
      if (
        index < 0 ||
        current.bytes.indexOf(block, index + 1) >= 0 ||
        current.bytes.indexOf(start) !==
          index + (r.block.startsWith("\n") ? 1 : 0) ||
        current.bytes.indexOf(end) !== index + block.indexOf(end) ||
        current.bytes.lastIndexOf(start) !== current.bytes.indexOf(start) ||
        current.bytes.lastIndexOf(end) !== current.bytes.indexOf(end)
      )
        throw new Error(`Installed block changed or duplicated: ${r.path}`);
      const left = current.bytes.subarray(0, index),
        right = current.bytes.subarray(index + block.length);
      const separator =
        left.length &&
        right.length &&
        left[left.length - 1] !== 10 &&
        right[0] !== 10 &&
        right[0] !== 13
          ? Buffer.from("\n")
          : Buffer.alloc(0);
      changes.push({
        path: r.path,
        before: current,
        after: {
          bytes: Buffer.concat([left, separator, right]),
          mode: current.mode,
        },
      });
    }
  }
  changes.push({ path: manifest, before: savedFile, after: null });
  return plan(changes, watched);
}
