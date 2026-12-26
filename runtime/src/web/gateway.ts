import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  renameSync,
  writeFileSync,
  unlinkSync,
  readFileSync,
} from "node:fs";
import { z } from "zod";
import type { Journal } from "../persistence/journal.js";
import { redactText } from "../logging/redact.js";
import { readOperator, OPERATOR_CREDENTIAL_FILE } from "../ipc/gateway.js";
import path from "node:path";

const host = "127.0.0.1";
const auditId = z.string().trim().min(1).max(128);
const auditText = z.string().trim().min(1).max(2048);
const candidateSchema = z.strictObject({
  revision: auditId,
  candidate: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  execution: auditId,
  checkRef: auditText,
});
const correctionSchema = z.strictObject({
  expectedRevision: auditId,
  revision: auditId,
  objective: auditText,
  scope: auditText,
  acceptance: auditText,
  completion: auditText,
  reason: auditText,
});
const scopeSchema = z.strictObject({
  id: z.string().min(1).max(128),
  revision: z.string().min(1).max(128),
  taskId: z.string().min(1).max(128),
  resource: z.string().min(1).max(2048),
  action: z.enum([
    "task.dispatch",
    "task.dispatch.read",
    "task.dispatch.docs",
    "pane.adopt",
    "resource.destroy",
    "resource.overwrite",
    "config.change",
    "external.publish",
    "external.merge",
    "worker.interrupt",
  ]),
  candidate: z.string().min(1).max(128),
  planRevision: z.string().min(1).max(128),
});
const approvalSchema = z.strictObject({
  scope: scopeSchema,
  evidence: z.string().trim().min(1).max(2048),
  expiresAt: z.iso.datetime(),
});
const sessionSchema = z.strictObject({
  actor: z.string().min(1).max(128),
  csrf: z.string().regex(/^[a-f0-9]{64}$/),
  expires: z.number().int().nonnegative(),
  credential: z.string().regex(/^[a-f0-9]{64}$/),
});
type Session = z.infer<typeof sessionSchema>;

/** Dedicated browser transport. A session authenticates an operator, not an unverified Human grant. */
export class WebGateway {
  private server: Server | undefined;
  private readonly sessions = new Map<string, Session>();
  private readonly addressFile: string;
  private published = false;
  port: number;
  private constructor(
    private readonly journal: Journal,
    private readonly runtimeDir: string,
    port: number,
  ) {
    this.port = port;
    this.addressFile = path.join(runtimeDir, "web.json");
    const file = path.join(runtimeDir, "web.sessions.json");
    let fd: number | undefined;
    try {
      fd = openSync(
        file,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      const stat = fstatSync(fd);
      if (
        !stat.isFile() ||
        stat.uid !== process.getuid?.() ||
        (stat.mode & 0o777) !== 0o600 ||
        stat.size > 1024 * 1024
      )
        throw new Error("Invalid dashboard session file");
      const sessions = z
        .array(z.tuple([z.string().regex(/^[a-f0-9]{64}$/), sessionSchema]))
        .parse(JSON.parse(readFileSync(fd, "utf8")));
      for (const [id, session] of sessions) {
        if (session.expires > Date.now()) this.sessions.set(id, session);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }

  private saveSessions(): void {
    for (const [id, session] of this.sessions) {
      if (session.expires <= Date.now()) this.sessions.delete(id);
    }
    const file = path.join(this.runtimeDir, "web.sessions.json");
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporary, JSON.stringify([...this.sessions]), {
        mode: 0o600,
        flag: "wx",
      });
      renameSync(temporary, file);
    } finally {
      try {
        unlinkSync(temporary);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
  }

  static async start(
    journal: Journal,
    runtimeDir: string,
    port = 0,
  ): Promise<WebGateway> {
    const gateway = new WebGateway(journal, runtimeDir, port);
    gateway.server = createServer((req, res) => gateway.handle(req, res));
    gateway.server.headersTimeout = 5000;
    gateway.server.requestTimeout = 5000;
    gateway.server.maxHeadersCount = 32;
    try {
      const listening = Promise.withResolvers<void>();
      gateway.server.once("error", listening.reject);
      gateway.server.listen(port, host, () => {
        gateway.server!.off("error", listening.reject);
        listening.resolve();
      });
      await listening.promise;
      const address = gateway.server.address();
      if (!address || typeof address === "string")
        throw new Error("Web address unavailable");
      gateway.port = address.port;
      // The daemon owns the single-writer lock; replace a crashed owner's stale address atomically.
      const temporary = path.join(runtimeDir, `web.json.${randomUUID()}.tmp`);
      try {
        writeFileSync(
          temporary,
          JSON.stringify({ host, port: address.port, version: 1 }),
          { mode: 0o600, flag: "wx" },
        );
        renameSync(temporary, gateway.addressFile);
      } catch (error) {
        try {
          unlinkSync(temporary);
        } catch (cleanupError) {
          if ((cleanupError as NodeJS.ErrnoException).code !== "ENOENT")
            throw cleanupError;
        }
        throw error;
      }
      gateway.published = true;
      return gateway;
    } catch (error) {
      await gateway.close();
      throw error;
    }
  }

  private send(res: ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    });
    res.end(JSON.stringify(body));
  }

  private asset(res: ServerResponse, name: string, type: string): void {
    const body = readFileSync(new URL(name, import.meta.url));
    res.writeHead(200, {
      "Content-Type": type,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy":
        "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    });
    res.end(body);
  }

  private async body(req: IncomingMessage): Promise<unknown> {
    let content = "";
    for await (const chunk of req) {
      content += chunk.toString();
      if (content.length > 8192) throw new Error("Oversized request");
    }
    return JSON.parse(content);
  }

  private authenticateOperator(req: IncomingMessage) {
    const credential = req.headers.authorization;
    if (typeof credential !== "string" || !/^Bearer [a-f0-9]{64}$/.test(credential)) return;
    const operator = readOperator(path.join(this.runtimeDir, OPERATOR_CREDENTIAL_FILE));
    if (operator && timingSafeEqual(Buffer.from(credential.slice(7)), Buffer.from(operator.token))) return operator;
  }

  private async handle(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    try {
      const origin = `http://${host}:${this.port}`;
      if (
        req.socket.remoteAddress !== host &&
        req.socket.remoteAddress !== `::ffff:${host}`
      )
        return this.send(res, 403, { error: "FORBIDDEN" });
      if (
        req.headers.host !== `${host}:${this.port}` ||
        (req.headers.origin !== undefined && req.headers.origin !== origin)
      )
        return this.send(res, 403, { error: "FORBIDDEN" });
      if (!req.url || req.url.includes("?") || req.url.includes("#"))
        return this.send(res, 400, { error: "INVALID_PATH" });
      const method = req.method;
      if (method === "GET" && req.url === "/")
        return this.asset(res, "dashboard.html", "text/html; charset=utf-8");
      if (method === "GET" && req.url === "/dashboard.css")
        return this.asset(res, "dashboard.css", "text/css; charset=utf-8");
      if (method === "GET" && req.url === "/dashboard.js")
        return this.asset(
          res,
          "dashboard.js",
          "text/javascript; charset=utf-8",
        );
      // MCP audit is read-only and uses an explicit bearer, never a browser session.
      if (method === "POST" && req.url === "/v1/audit-query") {
        if (req.headers.origin !== origin || req.headers["content-type"] !== "application/json")
          return this.send(res, 403, { error: "FORBIDDEN" });
        const operator = this.authenticateOperator(req);
        if (!operator) return this.send(res, 401, { error: "UNAUTHORIZED" });
        try {
          return this.send(res, 200, this.journal.auditQuery(operator.principal, await this.body(req)));
        } catch (error) {
          return error instanceof z.ZodError || error instanceof SyntaxError
            ? this.send(res, 400, { error: "INVALID_INPUT" })
            : this.send(res, 403, { error: "AUDIT_REQUEST_REFUSED" });
        }
      }
      if (method === "POST" && req.url === "/v1/session") {
        if (
          req.headers.origin !== origin ||
          req.headers["content-type"] !== "application/json"
        )
          return this.send(res, 403, { error: "FORBIDDEN" });
        const operator = this.authenticateOperator(req);
        if (!operator)
          return this.send(res, 401, { error: "UNAUTHORIZED" });
        const sessionId = randomBytes(32).toString("hex"),
          csrf = randomBytes(32).toString("hex");
        this.sessions.set(sessionId, {
          actor: operator.principal,
          csrf,
          expires: Date.now() + 30 * 60_000,
          credential: createHash("sha256").update(operator.token).digest("hex"),
        });
        this.saveSessions();
        res.setHeader(
          "Set-Cookie",
          `kz_session=${sessionId}; HttpOnly; SameSite=Strict; Path=/v1; Max-Age=1800`,
        );
        return this.send(res, 200, { csrf, actor: operator.principal });
      }
      const cookie = req.headers.cookie?.match(
        /(?:^|; )kz_session=([a-f0-9]{64})(?:;|$)/,
      )?.[1];
      const session = cookie ? this.sessions.get(cookie) : undefined;
      if (!session || session.expires <= Date.now()) {
        if (cookie && this.sessions.delete(cookie)) this.saveSessions();
        return this.send(res, 401, { error: "UNAUTHORIZED" });
      }
      const operator = readOperator(
        path.join(this.runtimeDir, OPERATOR_CREDENTIAL_FILE),
      );
      if (
        !operator ||
        operator.principal !== session.actor ||
        createHash("sha256").update(operator.token).digest("hex") !==
          session.credential
      ) {
        this.sessions.delete(cookie!);
        this.saveSessions();
        return this.send(res, 401, { error: "UNAUTHORIZED" });
      }
      if (
        method === "GET" &&
        req.url.startsWith("/v1/tasks/") &&
        req.url.endsWith("/time-health")
      ) {
        const task = req.url.slice("/v1/tasks/".length, -"/time-health".length);
        if (!task || !/^[A-Za-z0-9._-]{1,128}$/.test(task))
          return this.send(res, 400, { error: "INVALID_TASK" });
        try {
          return this.send(
            res,
            200,
            this.journal.timeHealth.project(task, new Date().toISOString()),
          );
        } catch (error) {
          if (error instanceof Error && error.message === "Unknown task")
            return this.send(res, 404, { error: "NOT_FOUND" });
          throw error;
        }
      }
      const auditRoute =
        /^\/v1\/tasks\/([A-Za-z0-9._-]{1,128})\/omp-audit(?:\/(confirm|correction|approve|accept|revoke))?$/.exec(
          req.url,
        );
      if (auditRoute) {
        const task = auditRoute[1]!;
        try {
          if (method === "GET" && !auditRoute[2])
            return this.send(
              res,
              200,
              this.journal.ompTaskEvidence(task, session.actor),
            );
          if (
            method !== "POST" ||
            process.env.KZ_SUV_OMP_CONTINUATION !== "1" ||
            req.headers.origin !== origin ||
            req.headers["x-csrf-token"] !== session.csrf ||
            req.headers["content-type"] !== "application/json"
          )
            return this.send(res, 403, { error: "FORBIDDEN" });
          const body = await this.body(req);
          const current = this.journal.workflow.current(task);
          const action = auditRoute[2];
          if (action !== "confirm" && current.author !== session.actor)
            return this.send(res, 403, { error: "FORBIDDEN" });
          if (action === "revoke") {
            const parsed = z.strictObject({ linkId: auditId }).safeParse(body);
            if (!parsed.success)
              return this.send(res, 400, { error: "INVALID_INPUT" });
            this.journal.ompContinuation.revoke(
              parsed.data.linkId,
              session.actor,
              task,
            );
            return this.send(res, 200, { revoked: true });
          }
          if (action === "approve" || action === "accept") {
            const parsed = candidateSchema.safeParse(body);
            if (!parsed.success)
              return this.send(res, 400, { error: "INVALID_INPUT" });
            const input = {
              ...parsed.data,
              task,
              evidenceRef: `human-${action}:${randomUUID()}`,
            };
            if (action === "approve")
              this.journal.approveOmpCandidate(input, session.actor);
            else this.journal.acceptOmpCandidate(input, session.actor);
            return this.send(res, 200, { evidenceRef: input.evidenceRef });
          }
          if (action !== "confirm" && action !== "correction")
            return this.send(res, 404, { error: "NOT_FOUND" });
          if (
            action === "correction" &&
            !/^human-(confirm|correction):/.test(current.source)
          )
            return this.send(res, 403, { error: "FORBIDDEN" });
          const parsed = correctionSchema.safeParse(body);
          if (!parsed.success)
            return this.send(res, 400, { error: "INVALID_INPUT" });
          const change = parsed.data;
          if (change.expectedRevision !== current.revision)
            return this.send(res, 409, { error: "STALE_BRIEF" });
          const ref = `human-${action}:${randomUUID()}`;
          const brief = {
            revision: change.revision,
            objective: redactText(change.objective),
            scope: redactText(change.scope),
            acceptance: redactText(change.acceptance),
            completion: redactText(change.completion),
          };
          const reason = redactText(change.reason);
          if (action === "confirm")
            this.journal.confirmOmpBrief(
              task,
              change.expectedRevision,
              brief,
              session.actor,
              ref,
              reason,
            );
          else
            this.journal.workflow.revise(
              task,
              change.revision,
              { ...current, ...brief, source: ref },
              reason,
              session.actor,
              ref,
            );
          return this.send(res, 200, {
            revision: change.revision,
            evidenceRef: ref,
          });
        } catch {
          return this.send(res, 403, { error: "AUDIT_REQUEST_REFUSED" });
        }
      }
      if (method === "GET" && req.url === "/v1/session")
        return this.send(res, 200, {
          csrf: session.csrf,
          actor: session.actor,
        });
      if (method === "POST" && req.url === "/v1/logout") {
        if (
          req.headers.origin !== origin ||
          req.headers["x-csrf-token"] !== session.csrf
        )
          return this.send(res, 403, { error: "FORBIDDEN" });
        this.sessions.delete(cookie!);
        try {
          this.saveSessions();
        } catch (error) {
          this.sessions.set(cookie!, session);
          throw error;
        }
        res.setHeader(
          "Set-Cookie",
          "kz_session=; HttpOnly; SameSite=Strict; Path=/v1; Max-Age=0",
        );
        return this.send(res, 200, { ok: true });
      }
      if (method === "GET" && req.url === "/v1/snapshot")
        return this.send(res, 200, this.journal.webSnapshot());
      if (method === "POST" && req.url === "/v1/updates") {
        if (
          req.headers.origin !== origin ||
          req.headers["x-csrf-token"] !== session.csrf ||
          req.headers["content-type"] !== "application/json"
        )
          return this.send(res, 403, { error: "FORBIDDEN" });
        const parsed = z
          .strictObject({
            after: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
          })
          .safeParse(await this.body(req));
        if (!parsed.success)
          return this.send(res, 400, { error: "INVALID_INPUT" });
        const snapshot = this.journal.webSnapshot();
        if (
          parsed.data.after > snapshot.cursor ||
          snapshot.cursor - parsed.data.after > 128
        )
          return this.send(res, 409, { error: "SNAPSHOT_REQUIRED" });
        const events = this.journal
          .eventsAfter(parsed.data.after, 128)
          .filter((e) => e.journalSequence <= snapshot.cursor)
          .map((e) => ({
            cursor: e.journalSequence,
            aggregateId: e.aggregateId,
            observedAt: e.observedAt,
            kind: "changed",
          }));
        return this.send(res, 200, {
          version: 1,
          cursor: snapshot.cursor,
          events,
          snapshot,
          freshness: "unknown",
          reconnect: "snapshot",
        });
      }
      if (method === "POST" && req.url === "/v1/approvals") {
        if (
          req.headers.origin !== origin ||
          req.headers["x-csrf-token"] !== session.csrf ||
          req.headers["content-type"] !== "application/json"
        )
          return this.send(res, 403, { error: "FORBIDDEN" });
        const parsed = approvalSchema.safeParse(await this.body(req));
        if (!parsed.success)
          return this.send(res, 400, { error: "INVALID_INPUT" });
        try {
          this.journal.webApprove(
            parsed.data.scope,
            session.actor,
            parsed.data.evidence,
            parsed.data.expiresAt,
          );
        } catch {
          return this.send(res, 403, { error: "POLICY_DENIED" });
        }
        return this.send(res, 200, { ok: true });
      }
      return this.send(res, 404, { error: "NOT_FOUND" });
    } catch {
      if (!res.headersSent) this.send(res, 400, { error: "INVALID_REQUEST" });
      else res.end();
    }
  }

  async close(): Promise<void> {
    this.sessions.clear();
    this.server?.closeAllConnections();
    if (this.server?.listening) {
      const closed = Promise.withResolvers<void>();
      this.server.close(() => closed.resolve());
      await closed.promise;
    }
    if (this.published) {
      try {
        unlinkSync(this.addressFile);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
  }
}
