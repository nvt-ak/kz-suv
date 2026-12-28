import { afterEach, expect, it, vi } from "vitest";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import type * as NodeFs from "node:fs";
import path from "node:path";
import {
  planSetup,
  planUninstall,
  type SetupOptions,
} from "../src/commands/setup.js";

const fault = vi.hoisted(() => ({ target: "", partial: false }));
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof NodeFs>();
  return {
    ...fs,
    writeFileSync: ((
      file: Parameters<typeof fs.writeFileSync>[0],
      data: Parameters<typeof fs.writeFileSync>[1],
      options?: Parameters<typeof fs.writeFileSync>[2],
    ) => {
      if (fault.partial && typeof file === "number") {
        fault.partial = false;
        fs.writeSync(file, Buffer.from("partial"));
        throw new Error("injected partial write");
      }
      return fs.writeFileSync(file, data, options);
    }) as typeof fs.writeFileSync,
    renameSync: (...args: Parameters<typeof fs.renameSync>) => {
      if (String(args[1]) === fault.target) {
        fault.target = "";
        throw new Error("injected rename failure");
      }
      return fs.renameSync(...args);
    },
  };
});
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});
function fixture(scope: SetupOptions["scope"] = "project") {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), "kz setup "));
  roots.push(root);
  const options: SetupOptions = {
    scope,
    projectDir: path.join(root, "project space"),
    home: path.join(root, "home space"),
    dataDir: path.join(root, "data space"),
  };
  mkdirSync(options.projectDir);
  mkdirSync(options.home);
  const files =
    scope === "project"
      ? [
          path.join(options.projectDir, "AGENTS.md"),
          path.join(options.projectDir, "CLAUDE.md"),
        ]
      : [
          path.join(options.home, ".agents", "AGENTS.md"),
          path.join(options.home, ".claude", "CLAUDE.md"),
        ];
  const manifest =
    scope === "project"
      ? path.join(options.projectDir, ".kz-suv-setup.json")
      : path.join(options.home, ".agents", ".kz-suv-setup.json");
  return { options, files, manifest, root };
}
it("restores original bytes and mode and removes newly created files", () => {
  const { options, files, manifest } = fixture();
  const original = Buffer.from([0, 1, 255, 65]);
  writeFileSync(files[0], original);
  chmodSync(files[0], 0o640);
  planSetup(options).apply();
  expect(readFileSync(`${files[0]}.bak`)).toEqual(original);
  expect(statSync(manifest).mode & 0o777).toBe(0o600);
  expect(readFileSync(files[1], "utf8")).toContain(
    JSON.stringify(options.dataDir),
  );
  expect(planSetup(options).files).toEqual([]);
  expect(() => planSetup({ ...options, dataDir: "other" })).toThrow(
    /uninstall/i,
  );
  planUninstall(options).apply();
  expect(readFileSync(files[0])).toEqual(original);
  expect(statSync(files[0]).mode & 0o777).toBe(0o640);
  expect(existsSync(files[1])).toBe(false);
  expect(existsSync(`${files[0]}.bak`)).toBe(false);
  expect(existsSync(manifest)).toBe(false);
});
it("preserves external edits and retains backup", () => {
  const { options, files } = fixture();
  writeFileSync(files[0], "original");
  planSetup(options).apply();
  writeFileSync(
    files[0],
    Buffer.concat([readFileSync(files[0]), Buffer.from("external\n")]),
  );
  planUninstall(options).apply();
  expect(readFileSync(files[0], "utf8")).toBe("original\nexternal\n");
  expect(readFileSync(`${files[0]}.bak`, "utf8")).toBe("original");
});
it("refuses collisions, tampered backups, and modified blocks before writes", () => {
  const { options, files } = fixture();
  writeFileSync(files[0], "first");
  writeFileSync(files[1], "second");
  writeFileSync(`${files[1]}.bak`, "unrelated");
  expect(() => planSetup(options)).toThrow(/backup/i);
  expect(readFileSync(files[0], "utf8")).toBe("first");
  rmSync(`${files[1]}.bak`);
  planSetup(options).apply();
  const installed = readFileSync(files[0]);
  writeFileSync(`${files[1]}.bak`, "tampered");
  expect(() => planUninstall(options)).toThrow(/backup/i);
  expect(readFileSync(files[0])).toEqual(installed);
  writeFileSync(`${files[1]}.bak`, "second");
  writeFileSync(
    files[1],
    readFileSync(files[1], "utf8").replace("kz-suv workflow", "changed"),
  );
  expect(() => planUninstall(options)).toThrow(/block/i);
  expect(readFileSync(files[0])).toEqual(installed);
});
it.each([
  ["project", "legacy"],
  ["global", "legacy"],
  ["project", "previous-slp"],
  ["global", "previous-slp"],
  ["project", "previous-routing"],
  ["global", "previous-routing"],
] as const)(
  "upgrades %s %s guidance without losing original files or uninstall safety",
  (scope, version) => {
    const { options, files, manifest } = fixture(scope);
    mkdirSync(path.dirname(files[0]), { recursive: true });
    writeFileSync(files[0], "Original rules\r\n");
    chmodSync(files[0], 0o640);
    planSetup(options).apply();
    const saved = JSON.parse(readFileSync(manifest, "utf8"));
    for (const record of saved.records) {
      const current = readFileSync(record.path, "utf8");
      const legacy =
        version === "legacy"
          ? record.block.replace(
              /\n\n### SLP task startup[\s\S]*?(?=\n<!-- kz-suv:end -->)/,
              "",
            )
          : version === "previous-slp"
            ? record.block.replace(
                /Delegation routing —[\s\S]*?(?=Gate B — Before delegated work,)/,
                "",
              )
            : record.block.replace(
                / Interface distinction:[\s\S]*?(?= Missing operator authentication)/,
                "",
              );
      const bytes = Buffer.from(current.replace(record.block, legacy));
      writeFileSync(record.path, bytes);
      record.block = legacy;
      record.installedHash = createHash("sha256").update(bytes).digest("hex");
    }
    writeFileSync(manifest, JSON.stringify(saved));
    planSetup(options).apply();
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      expect(text).toContain("Preflight:");
      expect(text).toContain("HC_OCHESTRATOR.md");
      expect(text).toContain("runtime/docs/agent-workflow.md");
      expect(text).toContain("Gate A —");
      expect(text).toContain("Gate B —");
      expect(text).toContain(
        "do not ask the Human or Operator to launch each Peer again",
      );
      expect(text).toContain("use herdr-app for SLP orchestration");
      expect(text).toContain(
        "Do not load or apply that CLI's skill or its HERDR_ENV=1 prerequisite to herdr-app",
      );
      expect(text).toContain("never inspect an arbitrary focused session");
      expect(text).toContain(
        "If the task explicitly requires a provision gateway, preserve that requirement",
      );
      expect(text).toContain("An existing intake/task ID cannot be reused");
      expect(text).toContain("Gate C —");
      expect(text).toContain(
        "Never assume a global installation supplies those files",
      );
    }
    expect(readFileSync(`${files[0]}.bak`, "utf8")).toBe("Original rules\r\n");
    expect(statSync(files[0]).mode & 0o777).toBe(0o640);
    expect(planSetup(options).files).toEqual([]);
    planUninstall(options).apply();
    expect(readFileSync(files[0], "utf8")).toBe("Original rules\r\n");
    expect(existsSync(files[1])).toBe(false);
  },
);

it("uses global paths and rejects unsafe symlinks", () => {
  const { options, files, root } = fixture("global");
  planSetup(options).apply();
  expect(existsSync(files[0])).toBe(true);
  expect(existsSync(files[1])).toBe(true);
  planUninstall(options).apply();
  rmSync(path.dirname(files[1]), { recursive: true });
  symlinkSync(root, path.dirname(files[1]));
  expect(() => planSetup(options)).toThrow(/unsafe/i);
  expect(existsSync(files[0])).toBe(false);
});
it("revalidates plans after confirmation", () => {
  const { options, files } = fixture();
  const setup = planSetup(options);
  writeFileSync(files[1], "new");
  expect(() => setup.apply()).toThrow(/changed/i);
  expect(existsSync(files[0])).toBe(false);
  rmSync(files[1]);
  planSetup(options).apply();
  const uninstall = planUninstall(options);
  writeFileSync(files[1], "changed");
  expect(() => uninstall.apply()).toThrow(/changed/i);
  expect(existsSync(files[0])).toBe(true);
});
it("rolls back both global directories after a later write fails", () => {
  const { options, files, manifest } = fixture("global");
  mkdirSync(path.dirname(files[0]));
  mkdirSync(path.dirname(files[1]));
  writeFileSync(files[0], "original first");
  writeFileSync(files[1], "original second");
  const setup = planSetup(options);
  fault.target = files[1];
  expect(() => setup.apply()).toThrow(/injected/);
  expect(readFileSync(files[0], "utf8")).toBe("original first");
  expect(readFileSync(files[1], "utf8")).toBe("original second");
  expect(existsSync(`${files[0]}.bak`)).toBe(false);
  expect(existsSync(`${files[1]}.bak`)).toBe(false);
  expect(existsSync(manifest)).toBe(false);
});
it("cleans up a partial exclusive backup write", () => {
  const { options, files, manifest } = fixture();
  writeFileSync(files[0], "original");
  const setup = planSetup(options);
  fault.partial = true;
  expect(() => setup.apply()).toThrow(/partial/);
  expect(existsSync(`${files[0]}.bak`)).toBe(false);
  expect(existsSync(manifest)).toBe(false);
  expect(readFileSync(files[0], "utf8")).toBe("original");
});
it("preserves mode changes and removes blocks with unicode paths", () => {
  const { options, files } = fixture();
  options.dataDir = "André/資料";
  writeFileSync(files[0], "original");
  planSetup(options).apply();
  chmodSync(files[0], 0o600);
  chmodSync(files[1], 0o600);
  planUninstall(options).apply();
  expect(readFileSync(files[0], "utf8")).toBe("original");
  expect(statSync(files[0]).mode & 0o777).toBe(0o600);
  expect(readFileSync(files[1], "utf8")).toBe("");
  expect(statSync(files[1]).mode & 0o777).toBe(0o600);
});
it("handles unicode guidance with external text", () => {
  const { options, files } = fixture();
  options.dataDir = "資料";
  writeFileSync(files[0], "original");
  planSetup(options).apply();
  writeFileSync(
    files[0],
    Buffer.concat([readFileSync(files[0]), Buffer.from("external\n")]),
  );
  planUninstall(options).apply();
  expect(readFileSync(files[0], "utf8")).toBe("original\nexternal\n");
});
it("rejects forged manifest paths and symlink targets or backups", () => {
  const { options, files, manifest, root } = fixture();
  planSetup(options).apply();
  const data = JSON.parse(readFileSync(manifest, "utf8"));
  data.records[0].path = path.join(root, "outside");
  writeFileSync(manifest, JSON.stringify(data));
  expect(() => planUninstall(options)).toThrow(/manifest/i);
  expect(existsSync(files[0])).toBe(true);
  rmSync(manifest);
  rmSync(files[0]);
  symlinkSync(files[1], files[0]);
  expect(() => planSetup(options)).toThrow(/unsafe/i);
  rmSync(files[0]);
  symlinkSync(files[1], `${files[0]}.bak`);
  expect(() => planSetup(options)).toThrow(/unsafe/i);
});
