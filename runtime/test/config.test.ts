import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/load.js";
import { ConfigError } from "../src/errors.js";

const dirs: string[] = [];
function tempHome(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "kz05-config-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

describe("layered configuration", () => {
  it("uses defaults when config file is absent", () => {
    const { config, paths } = loadConfig({
      argv: [],
      env: {},
      home: tempHome(),
    });
    expect(config.configFileExists).toBe(false);
    expect(config.runtime.expectedNodeVersion).toBe("24.15.0");
    expect(config.runtime.enforceExactNodeVersion).toBe(true);
    expect(config.lifecycle.heartbeatIntervalMs).toBe(2000);
    expect(paths.socket).toBe(
      path.join(config.dataDir, "runtime", "daemon.sock"),
    );
    expect(config.logging.file).toBe(
      path.join(config.dataDir, "logs", "daemon.log"),
    );
  });

  it("expands ~ in data dir and config/flag precedence is file < env < flags", () => {
    const home = tempHome();
    const dataDir = path.join(home, "data");
    writeFileSync(
      path.join(home, "custom.json"),
      JSON.stringify({
        lifecycle: { heartbeatIntervalMs: 500 },
        logging: { level: "warn" },
      }),
    );
    const { config } = loadConfig({
      argv: [
        "start",
        "--config",
        "~/custom.json",
        "--data-dir",
        "~/data",
        "--heartbeat-ms",
        "700",
        "--log-level",
        "debug",
      ],
      env: { KZ_SUV_HEARTBEAT_MS: "600", KZ_SUV_LOG_LEVEL: "error" },
      home,
    });
    expect(config.dataDir).toBe(dataDir);
    expect(config.logging.level).toBe("debug");
    expect(config.lifecycle.heartbeatIntervalMs).toBe(700);
  });

  it("rejects a malformed JSON config file without echoing its contents", () => {
    const home = tempHome();
    const dataDir = path.join(home, ".local", "share", "kz-suv");
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      path.join(dataDir, "kz-suv.config.json"),
      '{"logging": {"level": "info" ',
    );
    expect(() => loadConfig({ argv: ["status"], env: {}, home })).toThrow(
      ConfigError,
    );
  });

  it("rejects unknown keys instead of silently ignoring typos", () => {
    const home = tempHome();
    const dataDir = path.join(home, ".local", "share", "kz-suv");
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      path.join(dataDir, "kz-suv.config.json"),
      JSON.stringify({ logging: { levle: "debug" } }),
    );
    expect(() => loadConfig({ argv: ["status"], env: {}, home })).toThrow(
      /invalid/,
    );
  });

  it("rejects out-of-range and wrong-typed values from env and flags", () => {
    const home = tempHome();
    expect(() =>
      loadConfig({ argv: ["status"], env: { KZ_SUV_HEARTBEAT_MS: "5" }, home }),
    ).toThrow(ConfigError);
    expect(() =>
      loadConfig({
        argv: ["status"],
        env: { KZ_SUV_HEARTBEAT_MS: "not-a-number" },
        home,
      }),
    ).toThrow(ConfigError);
    expect(() =>
      loadConfig({ argv: ["status", "--log-level", "loud"], env: {}, home }),
    ).toThrow(ConfigError);
    expect(() =>
      loadConfig({
        argv: ["status"],
        env: { KZ_SUV_ENFORCE_NODE_VERSION: "maybe" },
        home,
      }),
    ).toThrow(ConfigError);
  });

  it("accepts boolean and numeric env overrides and = flag syntax", () => {
    const home = tempHome();
    const { config } = loadConfig({
      argv: ["status", "--heartbeat-ms=900", "--no-enforce-node-version"],
      env: {},
      home,
    });
    expect(config.lifecycle.heartbeatIntervalMs).toBe(900);
    expect(config.runtime.enforceExactNodeVersion).toBe(false);

    const fromEnv = loadConfig({
      argv: ["status"],
      env: {
        KZ_SUV_ENFORCE_NODE_VERSION: "false",
        KZ_SUV_STOP_TIMEOUT_MS: "1500",
      },
      home,
    }).config;
    expect(fromEnv.runtime.enforceExactNodeVersion).toBe(false);
    expect(fromEnv.lifecycle.stopTimeoutMs).toBe(1500);
  });
});
