/**
 * Redaction is the single enforcement point for anything leaving the daemon:
 * log lines, `config` output and `logs` reads. Secret material never becomes a
 * field name, log message or error string we control.
 */

const REDACTED = "[REDACTED]";

const SENSITIVE_SEGMENTS = new Set([
  "password",
  "passwd",
  "passphrase",
  "pwd",
  "secret",
  "token",
  "apikey",
  "authorization",
  "auth",
  "credential",
  "credentials",
  "cookie",
  "cookies",
  "sessiontoken",
  "sessionid",
  "privatekey",
  "accesskey",
  "clientsecret",
  "bearer",
  "signature",
]);

const SENSITIVE_JOINED = [
  "password",
  "passwd",
  "passphrase",
  "secret",
  "token",
  "apikey",
  "accesskey",
  "privatekey",
  "credential",
  "cookie",
  "authorization",
  "bearer",
  "sessionid",
];

export function normalizeKeySegments(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((segment) => segment.toLowerCase());
}

/** True when a field name looks like secret material. */
export function isSensitiveKey(
  key: string,
  extraKeys: readonly string[] = [],
): boolean {
  const segments = normalizeKeySegments(key);
  if (segments.length === 0) return false;
  const joined = segments.join("");
  for (const segment of segments)
    if (SENSITIVE_SEGMENTS.has(segment)) return true;
  if (SENSITIVE_JOINED.some((needle) => joined.includes(needle))) return true;
  for (const extra of extraKeys) {
    const extraSegments = normalizeKeySegments(extra).join("");
    if (extraSegments.length > 0 && joined.includes(extraSegments)) return true;
  }
  return false;
}

const VALUE_RULES: ReadonlyArray<{
  readonly pattern: RegExp;
  readonly replace: string;
}> = [
  // scheme://user:pass@host -> scheme://[REDACTED]@host
  {
    pattern: /([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]*)@/gi,
    replace: `$1${REDACTED}@`,
  },
  // scheme://token@host -> scheme://[REDACTED]@host
  {
    pattern: /([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+)@/gi,
    replace: `$1${REDACTED}@`,
  },
  // Authorization schemes: Bearer/Token/Basic <credential>
  {
    pattern: /\b(Bearer|Token|Basic)\s+[A-Za-z0-9._~+/-]{4,}=*/gi,
    replace: `$1 ${REDACTED}`,
  },
  // Known provider token prefixes.
  {
    pattern:
      /(?<![A-Za-z0-9_-])(?:sk|pk|rk|ghp|gho|ghu|ghs|ghr|github_pat|xox[baprs]|AKIA|ASIA)[A-Za-z0-9_-]{10,}/g,
    replace: REDACTED,
  },
  // key=value or "key": "value" for secret-looking keys inside free-form text.
  {
    pattern:
      /(\b[\w.-]*(?:password|passwd|passphrase|secret|token|api[_-]?key|authorization|credential|cookie|private[_-]?key|bearer)[\w.-]*\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;&]+)/gi,
    replace: `$1${REDACTED}`,
  },
];

/** Redacts secret-looking values inside an arbitrary string. */
export function redactText(input: string): string {
  let output = input;
  for (const rule of VALUE_RULES)
    output = output.replace(rule.pattern, rule.replace);
  return output;
}

const MAX_DEPTH = 12;

/**
 * Deep-redacts a value, returning a new structure. Keys whose names look
 * sensitive are replaced entirely; strings are passed through {@link redactText}.
 * `Error` instances keep name/message (redacted) plus stack.
 */
export function redactValue(
  value: unknown,
  options: {
    extraKeys?: readonly string[];
    depth?: number;
    seen?: WeakSet<object>;
  } = {},
): unknown {
  const extraKeys = options.extraKeys ?? [];
  const depth = options.depth ?? 0;
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactText(value);
  if (
    typeof value === "number" ||
    typeof value === "boolean" ||
    typeof value === "bigint"
  )
    return value;
  if (typeof value === "symbol") return redactText(String(value));
  if (typeof value === "function") return "[Function]";
  if (depth >= MAX_DEPTH) return "[Truncated]";

  // Ancestor-only cycle detection: a value reachable twice through different
  // branches is shared, not circular, and must be rendered at both positions.
  const seen = options.seen ?? new WeakSet<object>();
  if (seen.has(value as object)) return "[Circular]";
  seen.add(value as object);
  try {
    return redactNode(value, extraKeys, depth, seen);
  } finally {
    seen.delete(value as object);
  }
}

function redactNode(
  value: object,
  extraKeys: readonly string[],
  depth: number,
  seen: WeakSet<object>,
): unknown {
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    const record: Record<string, unknown> = {
      name: value.name,
      message: redactText(value.message),
    };
    if (value.stack) record.stack = redactText(value.stack);
    const code = (value as NodeJS.ErrnoException).code;
    if (code !== undefined) record.code = code;
    return record;
  }
  if (Buffer.isBuffer(value)) return `[Buffer length=${value.length}]`;
  if ("toJSON" in value && typeof value.toJSON === "function") {
    const json: unknown = value.toJSON();
    return redactValue(json, { extraKeys, depth: depth + 1, seen });
  }
  if (Array.isArray(value)) {
    return value.map((entry) =>
      redactValue(entry, { extraKeys, depth: depth + 1, seen }),
    );
  }

  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (isSensitiveKey(key, extraKeys)) {
      output[key] = entry === undefined || entry === null ? entry : REDACTED;
    } else {
      output[key] = redactValue(entry, { extraKeys, depth: depth + 1, seen });
    }
  }
  return output;
}

/**
 * Redacts one serialized JSON log line (Pino wire format) and returns it with
 * the same envelope shape. Non-JSON input falls back to plain text redaction.
 */
export function redactLogLine(
  line: string,
  extraKeys: readonly string[] = [],
): string {
  const trimmed = line.trim();
  if (trimmed.length === 0) return line;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return `${redactText(typeof parsed === "string" ? parsed : trimmed)}\n`;
    }
    return `${JSON.stringify(redactValue(parsed, { extraKeys }))}\n`;
  } catch {
    return `${redactText(trimmed)}\n`;
  }
}

export { REDACTED };
