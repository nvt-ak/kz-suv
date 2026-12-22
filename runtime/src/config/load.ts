import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ConfigError } from '../errors.js';
import { limitsSchema, type Limits } from '../ipc/protocol.js';
import { defaultDataDir, expandHome, resolvePaths, type RuntimePaths } from './paths.js';
import {
  DEFAULT_INPUT,
  inputConfigSchema,
  parseLayer,
  type InputConfig,
  type LogLevel,
} from './schema.js';

export interface ResolvedConfig {
  readonly dataDir: string;
  readonly ipc: Limits;
  readonly web: { readonly port: number };
  readonly herdr: {
    readonly endpoint: string;
    readonly machineId: string;
    readonly appSchema: string;
    readonly evidence: readonly string[];
  } | undefined;
  readonly configFile: string;
  readonly configFileExists: boolean;
  readonly logging: { readonly level: LogLevel; readonly file: string; readonly redactExtraKeys: readonly string[] };
  readonly lifecycle: {
    readonly heartbeatIntervalMs: number;
    readonly startTimeoutMs: number;
    readonly stopTimeoutMs: number;
  };
  readonly runtime: { readonly enforceExactNodeVersion: boolean; readonly expectedNodeVersion: string };
}

export interface LoadOptions {
  readonly argv?: readonly string[];
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly home?: string;
  readonly cwd?: string;
}

const ENV_MAP = {
  KZ_SUV_WEB_PORT: ['web', 'port'],
  KZ_SUV_LOG_LEVEL: ['logging', 'level'],
  KZ_SUV_LOG_FILE: ['logging', 'file'],
  KZ_SUV_HEARTBEAT_MS: ['lifecycle', 'heartbeatIntervalMs'],
  KZ_SUV_START_TIMEOUT_MS: ['lifecycle', 'startTimeoutMs'],
  KZ_SUV_STOP_TIMEOUT_MS: ['lifecycle', 'stopTimeoutMs'],
  KZ_SUV_ENFORCE_NODE_VERSION: ['runtime', 'enforceExactNodeVersion'],
  KZ_SUV_EXPECTED_NODE_VERSION: ['runtime', 'expectedNodeVersion'],
} as const;

const FLAG_MAP = {
  '--web-port': ['web', 'port'],
  '--log-level': ['logging', 'level'],
  '--log-file': ['logging', 'file'],
  '--heartbeat-ms': ['lifecycle', 'heartbeatIntervalMs'],
  '--start-timeout-ms': ['lifecycle', 'startTimeoutMs'],
  '--stop-timeout-ms': ['lifecycle', 'stopTimeoutMs'],
} as const;

type Leaf = readonly [keyof InputConfig, string];

function setLeaf(target: Record<string, unknown>, [section, key]: Leaf, value: unknown): void {
  const existing = target[section];
  const bucket = typeof existing === 'object' && existing !== null ? (existing as Record<string, unknown>) : {};
  bucket[key] = value;
  target[section] = bucket;
}

/** Deep merge of validated layers; later layers win per leaf, arrays replace. */
function mergeLayers(layers: readonly InputConfig[]): InputConfig {
  const merged: Record<string, unknown> = {};
  for (const layer of layers) {
    for (const [section, value] of Object.entries(layer)) {
      if (value === undefined) continue;
      const current = merged[section];
      if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        merged[section] = {
          ...(typeof current === 'object' && current !== null ? (current as Record<string, unknown>) : {}),
          ...(value as Record<string, unknown>),
        };
      } else {
        merged[section] = value;
      }
    }
  }
  return merged as InputConfig;
}

function coerceScalar(raw: string, kind: 'string' | 'number' | 'boolean'): unknown {
  if (kind === 'number') {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : raw;
  }
  if (kind === 'boolean') {
    if (raw === 'true' || raw === '1') return true;
    if (raw === 'false' || raw === '0') return false;
    return raw;
  }
  return raw;
}

const ENV_KIND: Record<string, 'string' | 'number' | 'boolean'> = {
  KZ_SUV_WEB_PORT: 'number',
  KZ_SUV_HEARTBEAT_MS: 'number',
  KZ_SUV_START_TIMEOUT_MS: 'number',
  KZ_SUV_STOP_TIMEOUT_MS: 'number',
  KZ_SUV_ENFORCE_NODE_VERSION: 'boolean',
};

const FLAG_KIND: Record<string, 'string' | 'number' | 'boolean'> = {
  '--web-port': 'number',
  '--heartbeat-ms': 'number',
  '--start-timeout-ms': 'number',
  '--stop-timeout-ms': 'number',
};

/** Extracts `--flag value` / `--flag=value` pairs without consuming other args. */
export function readFlags(argv: readonly string[]): Map<string, string> {
  const flags = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === undefined || !token.startsWith('--')) continue;
    const eq = token.indexOf('=');
    if (eq !== -1) {
      flags.set(token.slice(0, eq), token.slice(eq + 1));
      continue;
    }
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags.set(token, next);
      index += 1;
    } else {
      flags.set(token, 'true');
    }
  }
  return flags;
}

function envLayer(env: Readonly<Record<string, string | undefined>>): InputConfig {
  const draft: Record<string, unknown> = {};
  for (const [name, leaf] of Object.entries(ENV_MAP) as [string, Leaf][]) {
    const raw = env[name];
    if (raw === undefined || raw === '') continue;
    setLeaf(draft, leaf, coerceScalar(raw, ENV_KIND[name] ?? 'string'));
  }
  return draft as InputConfig;
}

function flagLayer(flags: Map<string, string>): InputConfig {
  const draft: Record<string, unknown> = {};
  for (const [name, leaf] of Object.entries(FLAG_MAP) as [string, Leaf][]) {
    const raw = flags.get(name);
    if (raw === undefined) continue;
    setLeaf(draft, leaf, coerceScalar(raw, FLAG_KIND[name] ?? 'string'));
  }
  if (flags.has('--no-enforce-node-version')) setLeaf(draft, ['runtime', 'enforceExactNodeVersion'], false);
  if (flags.has('--enforce-node-version')) setLeaf(draft, ['runtime', 'enforceExactNodeVersion'], true);
  return draft as InputConfig;
}

function readConfigFile(configFile: string): { layer: InputConfig; exists: boolean } {
  let raw: string;
  try {
    raw = readFileSync(configFile, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return { layer: {}, exists: false };
    throw new ConfigError(`cannot read config file ${configFile}`, [String(code ?? error)]);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new ConfigError(`config file ${configFile} is not valid JSON`, [(error as Error).message]);
  }
  const result = parseLayer(inputConfigSchema, parsed);
  if (!result.ok) throw new ConfigError(`config file ${configFile} is invalid`, result.issues);
  return { layer: result.value, exists: true };
}

export function loadConfig(options: LoadOptions = {}): { config: ResolvedConfig; paths: RuntimePaths } {
  const argv = options.argv ?? process.argv.slice(2);
  const env = options.env ?? process.env;
  const home = options.home ?? process.env.HOME ?? '';
  const flags = readFlags(argv);

  const cwd = options.cwd ?? process.cwd();
  const resolveInput = (input: string): string => path.resolve(cwd, expandHome(input, home));
  // Discover exactly one file from the bootstrap root; file dataDir never triggers a second read.
  const bootstrapRoot = resolveInput(flags.get('--data-dir') ?? env.KZ_SUV_DATA_DIR ?? defaultDataDir(home));
  const configFile = resolveInput(flags.get('--config') ?? env.KZ_SUV_CONFIG ?? path.join(bootstrapRoot, 'kz-suv.config.json'));

  const file = readConfigFile(configFile);
  const layers: InputConfig[] = [DEFAULT_INPUT, file.layer, envLayer(env), flagLayer(flags)];
  const merged = mergeLayers(layers);

  const validated = parseLayer(inputConfigSchema, merged);
  if (!validated.ok) throw new ConfigError('effective configuration is invalid', validated.issues);

  const value = validated.value;
  const logging = value.logging ?? {};
  const lifecycle = value.lifecycle ?? {};
  const runtime = value.runtime ?? {};
  const dataDir = resolveInput(flags.get('--data-dir') ?? env.KZ_SUV_DATA_DIR ?? value.dataDir ?? defaultDataDir(home));
  const paths = resolvePaths(dataDir, logging.file === undefined ? undefined : resolveInput(logging.file));

  const config: ResolvedConfig = {
    web: { port: value.web?.port ?? 4310 },
    herdr: value.herdr === undefined ? undefined : {
      ...value.herdr,
      endpoint: resolveInput(value.herdr.endpoint),
    },
    dataDir,
    ipc: limitsSchema.parse(value.ipc ?? {}),
    configFile,
    configFileExists: file.exists,
    logging: {
      level: logging.level ?? 'info',
      file: paths.logFile,
      redactExtraKeys: logging.redactExtraKeys ?? [],
    },
    lifecycle: {
      heartbeatIntervalMs: lifecycle.heartbeatIntervalMs ?? 2_000,
      startTimeoutMs: lifecycle.startTimeoutMs ?? 10_000,
      stopTimeoutMs: lifecycle.stopTimeoutMs ?? 10_000,
    },
    runtime: {
      enforceExactNodeVersion: runtime.enforceExactNodeVersion ?? true,
      expectedNodeVersion: runtime.expectedNodeVersion ?? '24.15.0',
    },
  };
  return { config, paths };
}

/** Config plus derived paths; the shape every command works from. */
export interface Context {
  readonly config: ResolvedConfig;
  readonly paths: RuntimePaths;
}

export function loadContext(options: LoadOptions = {}): Context {
  return loadConfig(options);
}
