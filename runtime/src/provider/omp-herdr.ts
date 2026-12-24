import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import type { DaemonHandle } from "../daemon.js";
import type { CanonicalRegistry } from "../persistence/canonical.js";
import { isProcessAlive } from "../lifecycle/identity.js";
import { nativeIdentity, type NativeIdentity } from "./omp-native.js";
import type { OmpTarget } from "./omp.js";

const pane = z.object({ pane: z.string().min(1), terminal: z.string().min(1) });
const listing = z.object({
  spaces: z.array(
    z.object({
      id: z.string(),
      tabs: z.array(z.object({ id: z.string(), terminals: z.array(pane) })),
    }),
  ),
});
const core = z.object({
  address: z.string(),
  pid: z.number().int().positive(),
  created_ms: z.number().int().positive(),
  state: z.literal("live"),
  foreground: z.object({
    name: z.literal("omp"),
    pid: z.number().int().positive(),
    cwd: z.string(),
  }),
});

export interface HerdrControl {
  list(): unknown;
  terminal(address: string): unknown;
  split(sourcePane: string, argv: string[]): unknown;
  close(paneId: string): void;
}

/** Only App mutates layout; Core provides terminal/foreground observations. No herdr CLI. */
export const cliHerdrControl: HerdrControl = {
  list: () =>
    JSON.parse(
      execFileSync("herdr-app", ["ls"], { encoding: "utf8", timeout: 5000 }),
    ),
  terminal: (address) =>
    JSON.parse(
      execFileSync("hc", ["get", address], { encoding: "utf8", timeout: 5000 }),
    ),
  split: (sourcePane, argv) =>
    JSON.parse(
      execFileSync(
        "herdr-app",
        [
          "do",
          "pane.split",
          "--direction",
          "right",
          "--pane",
          sourcePane,
          "--argv",
          JSON.stringify(argv),
        ],
        { encoding: "utf8", timeout: 10000 },
      ),
    ),
  close: (paneId) => {
    execFileSync("herdr-app", ["do", "pane.close", "--pane", paneId], {
      encoding: "utf8",
      timeout: 5000,
    });
  },
};

function location(
  control: HerdrControl,
  terminal: string,
): { space: string; tab: string; pane: string } {
  const found = listing
    .parse(control.list())
    .spaces.flatMap((space) =>
      space.tabs.flatMap((tab) =>
        tab.terminals
          .filter((t) => t.terminal === terminal)
          .map((t) => ({ space: space.id, tab: tab.id, pane: t.pane })),
      ),
    );
  if (found.length !== 1)
    throw new Error("Herdr terminal mapping is missing or ambiguous");
  return found[0]!;
}

export class UnboundOmpLaunchError extends Error {
  constructor(
    readonly paneId: string | undefined,
    readonly terminalId: string | undefined,
    cause: unknown,
  ) {
    super(
      `OMP launch unbound: pane=${paneId ?? "unknown"} terminal=${terminalId ?? "unknown"}; reconcile pane manually`,
      { cause },
    );
  }
}

export interface OwnedOmpLaunch {
  bridge: ReturnType<DaemonHandle["attachNativeOmp"]>;
  paneId: string;
  terminalId: string;
  /** Close only a still-matching pane, never an unrelated occupant. */
  close(): void;
}

export async function launchOwnedOmp(options: {
  daemon: DaemonHandle;
  registry: Pick<CanonicalRegistry, "entity" | "mappingHistory">;
  control: HerdrControl;
  sourceTerminal: string;
  cwd: string;
  ompBinary: string;
  extension: string;
  model: string;
  /** Resolve canonical IDs and authorized grant from this verified App/Core receipt. */
  target(binding: {
    pane: string;
    terminal: string;
    incarnation: string;
    identity: NativeIdentity;
  }): OmpTarget;
}): Promise<OwnedOmpLaunch> {
  const { control } = options;
  const source = location(control, options.sourceTerminal);
  const before = listing
    .parse(control.list())
    .spaces.flatMap((space) => space.tabs.flatMap((tab) => tab.terminals));
  const directory = mkdtempSync(join(tmpdir(), "kz16-owned-"));
  let receipt: z.infer<typeof pane> | undefined;
  let splitAttempted = false;
  let attached = false;
  try {
    const key = randomBytes(32).toString("hex");
    const keyFile = join(directory, "key");
    writeFileSync(keyFile, key, { flag: "wx", mode: 0o600 });
    const cwd = realpathSync(options.cwd);
    // Positional args preserve cwd and binary strings; do not deliver a task at launch.
    const argv = [
      "/bin/bash",
      "-c",
      'cd "$1" && export KZ16_NATIVE_SOCKET="$2" KZ16_NATIVE_KEY_FILE="$3" && exec "$4" --model "$5" --extension "$6"',
      "kz16-owned",
      cwd,
      join(directory, "omp.sock"),
      keyFile,
      options.ompBinary,
      options.model,
      options.extension,
    ];
    splitAttempted = true;
    receipt = pane.parse(control.split(source.pane, argv));
    if (
      before.some(
        (existing) =>
          existing.pane === receipt!.pane ||
          existing.terminal === receipt!.terminal,
      )
    )
      throw new Error("Herdr split reused an existing pane or terminal");
    const expected = { ...source, pane: receipt.pane };
    const sourceNow = location(control, options.sourceTerminal);
    if (
      sourceNow.space !== source.space ||
      sourceNow.tab !== source.tab ||
      sourceNow.pane !== source.pane
    )
      throw new Error("Herdr source pane changed during split");
    let incarnation: number | undefined;
    let identity: NativeIdentity | undefined;
    const assertLive = (): void => {
      const current = location(control, receipt!.terminal);
      if (
        current.space !== expected.space ||
        current.tab !== expected.tab ||
        current.pane !== expected.pane
      )
        throw new Error("Herdr pane mapping changed");
      const observed = core.parse(control.terminal(receipt!.terminal));
      if (
        observed.address !== receipt!.terminal ||
        observed.created_ms !== incarnation ||
        observed.pid !== identity?.pid ||
        observed.foreground.pid !== identity.pid ||
        realpathSync(observed.foreground.cwd) !== cwd ||
        identity.terminal !== receipt!.terminal ||
        realpathSync(identity.cwd) !== cwd
      )
        throw new Error("Herdr foreground incarnation changed");
    };
    // OMP creates this identity only after session_start; never adopt a pre-existing pane.
    const until = Date.now() + 5000;
    const file = join(directory, "identity.json");
    while (!existsSync(file) && Date.now() < until)
      await new Promise((resolve) => setTimeout(resolve, 25));
    const st = lstatSync(file);
    if (
      !st.isFile() ||
      st.uid !== process.getuid?.() ||
      (st.mode & 0o777) !== 0o600
    )
      throw new Error("Untrusted OMP identity file");
    identity = nativeIdentity.parse(JSON.parse(readFileSync(file, "utf8")));
    const observed = core.parse(control.terminal(receipt.terminal));
    incarnation = observed.created_ms;
    assertLive();
    const target = options.target({
      pane: receipt.pane,
      terminal: receipt.terminal,
      incarnation: String(incarnation),
      identity,
    });
    const canonicalPane = options.registry.entity(target.paneId);
    const canonicalTerminal = options.registry.entity(target.terminalId);
    const mapping = options.registry
      .mappingHistory()
      .findLast(
        (m) => m.relation === "pane-terminal" && m.from === target.paneId,
      );
    if (
      target.incarnation !== String(incarnation) ||
      canonicalPane?.kind !== "pane" ||
      canonicalPane.identity !== "verified" ||
      canonicalPane.externalId !== receipt.pane ||
      canonicalTerminal?.kind !== "terminal" ||
      canonicalTerminal.identity !== "verified" ||
      canonicalTerminal.externalId !== receipt.terminal ||
      canonicalPane.scope !== canonicalTerminal.scope ||
      canonicalTerminal.incarnation?.id !== target.incarnation ||
      mapping?.to !== target.terminalId ||
      mapping.freshness !== "fresh"
    )
      throw new Error("OMP canonical target disagrees with App/Core receipt");
    const socket = connect(join(directory, "omp.sock"));
    try {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          socket.destroy(new Error("OMP native socket connection timed out"));
        }, 5000);
        socket.once("connect", () => {
          clearTimeout(timeout);
          resolve();
        });
        socket.once("error", (error) => {
          clearTimeout(timeout);
          reject(error);
        });
      });
      assertLive();
      const bridge = options.daemon.attachNativeOmp(target, socket, {
        key,
        identity,
        assertLive,
      });
      await bridge.bound;
      attached = true;
      let closed = false;
      return {
        bridge,
        paneId: receipt.pane,
        terminalId: receipt.terminal,
        close() {
          if (closed) return;
          try {
            const present = listing.parse(control.list()).spaces.some((space) =>
              space.tabs.some((tab) => tab.terminals.some(
                (t) => t.pane === receipt!.pane || t.terminal === receipt!.terminal)));
            if (!present) {
              // Already closed in App: settled only once the worker process is gone too.
              if (isProcessAlive(identity!.pid))
                throw new Error("Herdr pane is gone but its OMP process is still alive");
              closed = true;
              return;
            }
            // The worker may have exited before shutdown; only close its still-bound pane.
            const current = location(control, receipt!.terminal);
            if (current.space !== expected.space || current.tab !== expected.tab || current.pane !== expected.pane)
              throw new Error("Herdr pane mapping changed");
            const observed = control.terminal(receipt!.terminal);
            if (core.safeParse(observed).success) {
              assertLive();
            } else {
              const finished = z.object({ address: z.literal(receipt!.terminal), pid: z.literal(identity!.pid),
                created_ms: z.literal(incarnation!), state: z.literal("finished"),
                // Core omits foreground once the program has exited.
                foreground: z.null().optional() }).safeParse(observed);
              if (!finished.success) throw new Error("Herdr foreground incarnation changed");
            }
            control.close(receipt!.pane);
            closed = true;
          } finally {
            try {
              bridge.close();
            } finally {
              rmSync(directory, { recursive: true, force: true });
            }
          }
        },
      };
    } catch (error) {
      socket.destroy();
      throw error;
    }
  } catch (error) {
    if (splitAttempted)
      throw new UnboundOmpLaunchError(receipt?.pane, receipt?.terminal, error);
    throw error;
  } finally {
    if (!attached) rmSync(directory, { recursive: true, force: true });
  }
}
