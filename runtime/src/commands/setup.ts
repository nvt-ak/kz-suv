import { createHash, randomBytes } from "node:crypto";
import { chmodSync, closeSync, fchmodSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

export type SetupOptions = { scope: "project" | "global"; projectDir: string; home: string; dataDir: string };
export type SetupPlan = { files: string[]; apply(): void };
type Snapshot = { bytes: Buffer; mode: number } | null;
type RecordEntry = { path: string; existed: boolean; mode: number | null; originalHash: string | null; installedHash: string; block: string; backupHash: string | null };
type Manifest = { version: 1; scope: SetupOptions["scope"]; dataDir: string; records: RecordEntry[] };
type Change = { path: string; before: Snapshot; after: Snapshot; exclusive?: boolean };
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const digest = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

function paths(options: SetupOptions) {
  if (options.scope !== "project" && options.scope !== "global") throw new Error("Invalid setup scope");
  const project = path.resolve(options.projectDir), home = path.resolve(options.home);
  return options.scope === "project"
    ? { targets: [path.join(project, "AGENTS.md"), path.join(project, "CLAUDE.md")], manifest: path.join(project, ".kz-suv-setup.json") }
    : { targets: [path.join(home, ".agents", "AGENTS.md"), path.join(home, ".claude", "CLAUDE.md")], manifest: path.join(home, ".agents", ".kz-suv-setup.json") };
}
function stat(file: string) {
  try { return lstatSync(file); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
}
function checkParents(file: string) {
  let dir = path.dirname(file);
  while (true) {
    const info = stat(dir);
    if (info && (!info.isDirectory() || info.isSymbolicLink())) throw new Error(`Unsafe parent directory: ${dir}`);
    const parent = path.dirname(dir); if (parent === dir) break; dir = parent;
  }
}
function snapshot(file: string): Snapshot {
  checkParents(file);
  const info = stat(file);
  if (!info) return null;
  if (!info.isFile() || info.isSymbolicLink()) throw new Error(`Unsafe nonregular file: ${file}`);
  return { bytes: readFileSync(file), mode: info.mode & 0o7777 };
}
function same(a: Snapshot, b: Snapshot) { return a === null ? b === null : b !== null && a.mode === b.mode && a.bytes.equals(b.bytes); }
function guidance(dataDir: string) {
  return `<!-- kz-suv:start -->\n## kz-suv workflow\nSummary: Inspect evidence using the read-only kz-suv MCP tools and respect human authority.\n\nData directory: ${JSON.stringify(dataDir)}\n\nUse get_task_evidence, then get_task_evidence_details for relevant details. Keep task, revision, and execution identities distinct. Never fabricate evidence: unknown is not absent. Respect author and member authority; never approve or accept your own work. Continue an existing session only with KZ_SUV_OMP_CONTINUATION=1, operator authorization, and an observed source session epoch. Do not restart services or change credentials on your own.\n<!-- kz-suv:end -->\n`;
}
function parseManifest(bytes: Buffer, options: SetupOptions, targets: string[]): Manifest {
  let value: Manifest;
  try { value = JSON.parse(bytes.toString("utf8")) as Manifest; } catch { throw new Error("Invalid setup manifest"); }
  if (!value || value.version !== 1 || value.scope !== options.scope || typeof value.dataDir !== "string" || !Array.isArray(value.records) || value.records.length !== targets.length) throw new Error("Invalid setup manifest");
  for (let i = 0; i < targets.length; i++) {
    const r = value.records[i];
    if (!r || r.path !== targets[i] || typeof r.existed !== "boolean" || !digest(r.installedHash) || typeof r.block !== "string" || (r.block !== guidance(value.dataDir) && r.block !== `\n${guidance(value.dataDir)}`) || (r.existed ? (!Number.isInteger(r.mode) || (r.mode as number) < 0 || (r.mode as number) > 0o7777 || !digest(r.originalHash) || r.backupHash !== r.originalHash) : (r.mode !== null || r.originalHash !== null || r.backupHash !== null))) throw new Error("Invalid setup manifest record");
  }
  return value;
}
function atomic(file: string, value: Snapshot, exclusive = false) {
  if (value === null) { unlinkSync(file); return; }
  if (exclusive) {
    const fd = openSync(file, "wx", value.mode);
    try { writeFileSync(fd, value.bytes); fchmodSync(fd, value.mode); closeSync(fd); }
    catch (error) { try { closeSync(fd); } catch {} unlinkSync(file); throw error; }
    return;
  }
  const temp = path.join(path.dirname(file), `.${path.basename(file)}.${randomBytes(12).toString("hex")}.tmp`);
  try { writeFileSync(temp, value.bytes, { flag: "wx", mode: value.mode }); chmodSync(temp, value.mode); renameSync(temp, file); }
  finally { try { unlinkSync(temp); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; } }
}
function plan(changes: Change[], watched: Map<string, Snapshot>): SetupPlan {
  return { files: changes.map(c => c.path), apply() {
    for (const [file, before] of watched) if (!same(snapshot(file), before)) throw new Error(`File changed after confirmation: ${file}`);
    const createdDirs: string[] = [], applied: Change[] = [];
    try {
      for (const change of changes) {
        const missing: string[] = []; let dir = path.dirname(change.path);
        while (!stat(dir)) { missing.push(dir); dir = path.dirname(dir); }
        for (const item of missing.reverse()) { mkdirSync(item, { mode: 0o700 }); createdDirs.push(item); }
        checkParents(change.path);
        atomic(change.path, change.after, change.exclusive);
        applied.push(change);
      }
    } catch (error) {
      const failures: unknown[] = [];
      for (const change of applied.reverse()) try { atomic(change.path, change.before); } catch (e) { failures.push(e); }
      for (const dir of createdDirs.reverse()) try { rmdirSync(dir); } catch (e) { failures.push(e); }
      if (failures.length) throw new AggregateError([error, ...failures], "Setup failed and rollback was incomplete");
      throw error;
    }
  } };
}
export function planSetup(options: SetupOptions): SetupPlan {
  const { targets, manifest } = paths(options), watched = new Map<string, Snapshot>();
  const get = (file: string) => { const value = snapshot(file); watched.set(file, value); return value; };
  const existing = get(manifest);
  if (existing) {
    if ((existing.mode & 0o077) !== 0) throw new Error("Setup manifest must be owner-only");
    const saved = parseManifest(existing.bytes, options, targets);
    if (saved.dataDir !== options.dataDir) throw new Error("Data directory changed; uninstall first");
    for (const r of saved.records) {
      const current = get(r.path), backup = get(`${r.path}.bak`);
      if (!current || hash(current.bytes) !== r.installedHash || (r.existed ? !backup || hash(backup.bytes) !== r.backupHash : backup !== null)) throw new Error("Existing installation has changed; uninstall first");
    }
    return plan([], watched);
  }
  const changes: Change[] = [], records: RecordEntry[] = [];
  for (const target of targets) {
    const before = get(target), backupPath = `${target}.bak`, backup = get(backupPath);
    if (backup) throw new Error(`Backup already exists: ${backupPath}`);
    if (before && (before.bytes.includes(Buffer.from("<!-- kz-suv:start -->")) || before.bytes.includes(Buffer.from("<!-- kz-suv:end -->")))) throw new Error(`Existing kz-suv block: ${target}`);
    const block = `${before && before.bytes.length > 0 && before.bytes[before.bytes.length - 1] !== 10 ? "\n" : ""}${guidance(options.dataDir)}`;
    const installed = Buffer.concat([before?.bytes ?? Buffer.alloc(0), Buffer.from(block)]);
    if (before) changes.push({ path: backupPath, before: null, after: before, exclusive: true });
    changes.push({ path: target, before, after: { bytes: installed, mode: before?.mode ?? 0o644 } });
    records.push({ path: target, existed: !!before, mode: before?.mode ?? null, originalHash: before ? hash(before.bytes) : null, installedHash: hash(installed), block, backupHash: before ? hash(before.bytes) : null });
  }
  const data: Manifest = { version: 1, scope: options.scope, dataDir: options.dataDir, records };
  changes.push({ path: manifest, before: null, after: { bytes: Buffer.from(`${JSON.stringify(data, null, 2)}\n`), mode: 0o600 }, exclusive: true });
  return plan(changes, watched);
}
export function planUninstall(options: SetupOptions): SetupPlan {
  const { targets, manifest } = paths(options), watched = new Map<string, Snapshot>();
  const get = (file: string) => { const value = snapshot(file); watched.set(file, value); return value; };
  const savedFile = get(manifest);
  if (!savedFile) return plan([], watched);
  if ((savedFile.mode & 0o077) !== 0) throw new Error("Setup manifest must be owner-only");
  const saved = parseManifest(savedFile.bytes, options, targets), changes: Change[] = [];
  for (const r of saved.records) {
    const current = get(r.path), backupPath = `${r.path}.bak`, backup = get(backupPath);
    if (!current) throw new Error(`Installed file missing: ${r.path}`);
    if (r.existed && (!backup || hash(backup.bytes) !== r.backupHash || backup.mode !== r.mode)) throw new Error(`Backup changed or missing: ${backupPath}`);
    if (hash(current.bytes) === r.installedHash && (r.existed || current.mode === 0o644)) {
      changes.push({ path: r.path, before: current, after: r.existed && backup ? { bytes: backup.bytes, mode: current.mode } : null });
      if (r.existed) changes.push({ path: backupPath, before: backup, after: null });
    } else {
      const block = Buffer.from(r.block), index = current.bytes.indexOf(block);
      const start = Buffer.from("<!-- kz-suv:start -->"), end = Buffer.from("<!-- kz-suv:end -->");
      if (index < 0 || current.bytes.indexOf(block, index + 1) >= 0 || current.bytes.indexOf(start) !== index + (r.block.startsWith("\n") ? 1 : 0) || current.bytes.indexOf(end) !== index + block.indexOf(end) || current.bytes.lastIndexOf(start) !== current.bytes.indexOf(start) || current.bytes.lastIndexOf(end) !== current.bytes.indexOf(end)) throw new Error(`Installed block changed or duplicated: ${r.path}`);
      const left = current.bytes.subarray(0, index), right = current.bytes.subarray(index + block.length);
      const separator = left.length && right.length && left[left.length - 1] !== 10 && right[0] !== 10 && right[0] !== 13 ? Buffer.from("\n") : Buffer.alloc(0);
      changes.push({ path: r.path, before: current, after: { bytes: Buffer.concat([left, separator, right]), mode: current.mode } });
    }
  }
  changes.push({ path: manifest, before: savedFile, after: null });
  return plan(changes, watched);
}
