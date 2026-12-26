import { homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { planSetup, planUninstall } from "./setup.js";
import { EXIT } from "../errors.js";

export async function runSetupCommand(command: "setup" | "uninstall", flags: Map<string, string | boolean>, dataDir: string): Promise<number> {
  const interactive = Boolean(stdin.isTTY && stdout.isTTY);
  const terminal = interactive ? createInterface({ input: stdin, output: stdout }) : undefined;
  try {
    let scope = flags.get("--scope");
    if (scope === undefined && terminal) {
      const answer = (await terminal.question("Instruction scope: project or global? [project] ")).trim();
      scope = answer || "project";
    }
    if (scope !== "project" && scope !== "global") throw new Error("Specify --scope project or --scope global");
    if (scope === "global" && flags.has("--project")) throw new Error("--project is only valid with --scope project");
    const project = flags.get("--project");
    if (project !== undefined && typeof project !== "string") throw new Error("--project requires a path");
    const options = { scope, projectDir: path.resolve(project ?? process.cwd()), home: homedir(), dataDir } as const;
    const plan = command === "setup" ? planSetup(options) : planUninstall(options);
    stdout.write(`${command === "setup" ? "Merge kz-suv instructions into" : "Remove kz-suv instructions from"}:\n${plan.files.map(file => `  ${file}`).join("\n")}\n`);
    if (plan.files.length) {
      const confirmed = flags.has("--yes") || Boolean(terminal && /^(y|yes)$/i.test((await terminal.question(command === "setup" ? "Existing files will be backed up to .bak. Continue? [y/N] " : "Restore originals or remove only the unchanged kz-suv block, preserving later edits. Continue? [y/N] ")).trim()));
      if (!confirmed) {
        stdout.write("Cancelled; no files changed. Use --yes for explicit non-interactive confirmation.\n");
        return EXIT.refused;
      }
      plan.apply();
    }
    if (command === "setup") {
      stdout.write(`\nOptional MCP client entry (under your client's server registry):\n${JSON.stringify({ "kz-suv-audit": { type: "stdio", command: "kz-suv", args: ["audit-mcp", "--data-dir", dataDir] } }, null, 2)}\nNo credential belongs in this configuration. Provision runtime/policy.operator.json separately before daemon start.\n`);
    } else {
      stdout.write("Instruction cleanup complete. Daemon, data, credentials and npm package were not removed. To remove the package separately: npm uninstall -g kz-suv\n");
    }
    return EXIT.ok;
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : "Instruction setup failed"}\n`);
    return EXIT.config;
  } finally {
    terminal?.close();
  }
}
