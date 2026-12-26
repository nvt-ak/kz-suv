import { mkdtempSync, rmSync, chmodSync, writeFileSync, lstatSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createConnection, type Socket } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { Journal } from '../src/persistence/journal.js';
import { Gateway, OPERATOR_CREDENTIAL_FILE, readLocalToken } from '../src/ipc/gateway.js';
import { LocalClient } from '../src/ipc/client.js';
import { Frames, envelope, limitsSchema, type Envelope } from '../src/ipc/protocol.js';

let dir: string, socketPath: string, journal: Journal, gateway: Gateway;
const sockets: Socket[] = [];
const clients: LocalClient[] = [];
const limits = limitsSchema.parse({ heartbeatMs: 20, timeoutMs: 200, pageSize: 1 });
beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'kz-ipc-'));
  socketPath = path.join(dir, 'daemon.sock');
  journal = new Journal({ file: path.join(dir, 'db'), busyTimeoutMs: 10 });
  gateway = new Gateway(socketPath, journal, limits);
  await gateway.start();
});
afterEach(async () => { clients.forEach(c => c.close()); clients.length = 0; sockets.forEach(s => s.destroy()); sockets.length = 0; await gateway.close(); journal.close(); rmSync(dir, { recursive: true, force: true }); });
async function raw(token = readLocalToken(gateway.tokenFile), versions = [1]) {
  const socket = createConnection(socketPath); sockets.push(socket);
  const messages: Envelope[] = [];
  const frames = new Frames(65536);
  socket.on('data', chunk => frames.push(chunk, value => messages.push(value as Envelope)));
  socket.on('error', () => {});
  await new Promise<void>(resolve => socket.once('connect', resolve));
  const send = (family: Envelope['family'], payload: unknown) => socket.write(JSON.stringify(envelope(family, payload, { clientId: 'consumer', component: 'test' })) + '\n');
  send('hello', { versions, token });
  return { socket, messages, send };
}
async function until(predicate: () => boolean) { await expect.poll(predicate, { timeout: 1500, interval: 5 }).toBe(true); }
function ingest(n: number) {
  journal.ingest({ id: `e${n}`, aggregateId: 'a', aggregateSequence: n, sourceId: 's', connectionEpoch: 'c', lifetime: 'l', observedAt: new Date().toISOString(), payloadVersion: 1, payload: { n, coreToken: 'private' } }, { version: n, state: { n, coreToken: 'private' } });
}
it('authenticates and fails closed for wrong token, version and source rebinding', async () => {
  expect(lstatSync(socketPath).mode & 0o777).toBe(0o600);
  for (const [token, versions, code] of [['x'.repeat(64), [1], 'AUTH_FAILED'], [readLocalToken(gateway.tokenFile), [9], 'NEGOTIATION_FAILED']] as const) {
    const c = await raw(token, [...versions]);
    await until(() => c.messages.some(m => m.family === 'error'));
    expect(c.messages[0]!.payload).toEqual({ code });
  }
  const c = await raw(); await until(() => c.messages.some(m => m.family === 'hello'));
  c.socket.write(JSON.stringify(envelope('heartbeat', {}, { clientId: 'other', component: 'test' })) + '\n');
  await until(() => c.messages.some(m => m.family === 'error'));
  expect(c.messages.at(-1)!.payload).toEqual({ code: 'AUTH_FAILED' });
});
it('commits before ACK, deduplicates across reconnect, rejects conflicts and unauthorized dispatch', async () => {
  const c = await raw(); await until(() => c.messages.length > 0);
  const payload = { idempotencyKey: 'k', action: 'record.intent', intent: 'inspect' };
  c.send('command.submit', payload);
  await until(() => c.messages.some(m => m.family === 'command.ack'));
  const receipt = c.messages.find(m => m.family === 'command.ack')!.payload;
  const db = new DatabaseSync(path.join(dir, 'db'));
  expect(db.prepare('SELECT count(*) AS n FROM ipc_receipts').get()!.n).toBe(1); db.close();
  const d = await raw(); await until(() => d.messages.length > 0); d.send('command.submit', payload);
  await until(() => d.messages.some(m => m.family === 'command.ack'));
  expect(d.messages.find(m => m.family === 'command.ack')!.payload).toEqual(receipt);
  d.send('command.submit', { ...payload, intent: 'different' });
  await until(() => d.messages.some(m => m.family === 'error'));
  expect(d.messages.at(-1)!.payload).toEqual({ code: 'DEDUP_CONFLICT' });
  c.send('command.submit', { ...payload, action: 'core.send' });
  await until(() => c.messages.some(m => m.family === 'error'));
  expect(c.messages.filter(m => m.family === 'command.ack')).toHaveLength(1);
});
it('does not ACK when durable acceptance cannot commit', async () => {
  const c = await raw(); await until(() => c.messages.length > 0);
  const db = new DatabaseSync(path.join(dir, 'db')); db.exec('BEGIN IMMEDIATE');
  c.send('reconcile.request', { idempotencyKey: 'r', reason: 'refresh' });
  await until(() => c.messages.some(m => m.family === 'error'));
  db.exec('ROLLBACK'); db.close();
  expect(c.messages.some(m => m.family === 'command.ack')).toBe(false);
});
it('pins operator assessments and override decisions to exact rule versions, actions and executions', async () => {
  journal.createDispatchTask('workflow', 'task', 'room', 'r1', 'lead');
  const p = journal.executionProvenance;
  const base = { task: 'task', source: 'bridge', evidence: 'trace', observedAt: new Date().toISOString(), coverage: 'observed' as const };
  const v1 = { ...base, briefRevision: 'r1', assignment: 'grant', execution: 'run-1' };
  const v2 = { ...base, briefRevision: 'r2', assignment: 'grant', execution: 'run-2' };
  const source = (subject: string, hash: string, supersedes?: string) => p.record({ ...base, kind: 'source', subject,
    instructionKind: 'rule', reference: `${subject}.md`, hash, scope: '/work', ...(supersedes ? { supersedes } : {}) });
  const expose = (scope: typeof v1, subject: string, sourceVersionId: string, level: 'available' | 'loaded', coverage: 'observed' | 'partial' = 'observed', instruction = 'guide') =>
    p.record({ ...scope, kind: 'exposure', subject, instruction, sourceVersionId, level, coverage });
  const action = (scope: typeof v1, subject: string) => {
    p.record({ ...scope, kind: 'call', subject, tool: 'read', operation: 'tool_execution' });
    return p.record({ ...scope, kind: 'attempt', subject: `${subject}:1`, call: subject, attempt: 1, outcome: 'success' });
  };
  const versionA = source('guide', 'A');
  const available = expose(v1, 'available', versionA, 'available');
  const partial = expose(v1, 'partial', versionA, 'loaded', 'partial');
  const legacy = expose(v1, 'legacy', versionA, 'loaded');
  journal.db.prepare("UPDATE execution_provenance SET data=json_remove(data,'$.sourceVersionId') WHERE id=?").run(legacy);
  const exposureA = expose(v1, 'full-a', versionA, 'loaded');
  const actionA = action(v1, 'read-a');
  const precedenceExposureId = expose(v1, 'precedence', source('higher', 'H'), 'loaded', 'observed', 'higher');
  const versionB = source('guide', 'B', versionA);
  expect(() => expose(v2, 'wrong rule', versionB, 'loaded', 'observed', 'higher')).toThrow(/source version/);
  const exposureB = expose(v2, 'full-b', versionB, 'loaded');
  const actionB = action(v2, 'read-b');
  const target = { task: 'task', exposureId: exposureA, actionId: actionA, obligation: 'Do not edit files' };
  const payload = { ...target, action: 'Only read files', assessor: 'peer', evidence: 'session:12', rationale: 'No write call', decision: 'confirmed', verdict: 'compliant' };

  const local = await raw(); await until(() => local.messages.some(m => m.family === 'hello'));
  local.send('task.assess', payload);
  await until(() => local.messages.some(m => m.family === 'error'));
  expect(local.messages.at(-1)!.payload).toEqual({ code: 'FORBIDDEN_FAMILY' });
  const nonOperator = await raw(); await until(() => nonOperator.messages.some(m => m.family === 'hello'));
  nonOperator.send('task.rule.override', { ...target, rationale: 'explicit exception' });
  await until(() => nonOperator.messages.some(m => m.family === 'error'));
  expect(nonOperator.messages.at(-1)!.payload).toEqual({ code: 'FORBIDDEN_FAMILY' });

  const operatorToken = 'b'.repeat(64);
  writeFileSync(path.join(dir, OPERATOR_CREDENTIAL_FILE), JSON.stringify({ principal: 'human', token: operatorToken }), { mode: 0o600 });
  await gateway.close(); gateway = new Gateway(socketPath, journal, limits); await gateway.start();
  const c = await raw(operatorToken); await until(() => c.messages.some(m => m.family === 'hello'));
  const replies = () => c.messages.filter(m => m.family === 'command.result' || m.family === 'error');
  const request = async (family: 'task.assess' | 'task.rule.override', input: object) => {
    const seen = replies().length;
    c.send(family, input);
    await until(() => replies().length > seen);
    return replies().at(-1)!.payload as { id?: string; code?: string; message?: string };
  };
  const assess = (change: object = {}) => request('task.assess', { ...payload, ...change });
  const refused = { code: 'ASSESSMENT_REFUSED' };
  for (const exposureId of [available, partial, legacy, 'missing']) expect(await assess({ exposureId })).toMatchObject(refused);
  expect(await assess({ actionId: actionB })).toMatchObject(refused);
  expect(await assess({ submittedBy: 'spoofed' })).toMatchObject(refused);
  expect(await assess({ verdict: 'valid_override' })).toMatchObject(refused);
  expect(await assess({ verdict: 'violation', precedenceExposureId: exposureB })).toMatchObject(refused);
  const first = await assess();
  expect(first.id).toBeDefined();
  const rerun = await assess({ exposureId: exposureB, actionId: actionB });
  expect(rerun.id).toBeDefined();
  expect(await assess()).toMatchObject(refused);
  expect(await assess({ exposureId: exposureB, actionId: actionB, supersedes: first.id })).toMatchObject(refused);
  expect(await assess({ verdict: 'violation', supersedes: first.id })).toMatchObject(refused);
  const corrected = await assess({ verdict: 'violation', precedenceExposureId, supersedes: first.id });
  expect(corrected.id).toBeDefined();
  expect(await assess({ supersedes: first.id })).toMatchObject(refused);
  const decision = await request('task.rule.override', { ...target, rationale: 'explicit exception' });
  expect(decision.id).toBeDefined();
  expect(await assess({ verdict: 'valid_override', exposureId: exposureB, actionId: actionB, supersedes: rerun.id, overrideDecisionId: decision.id })).toMatchObject(refused);
  const override = await assess({ verdict: 'valid_override', supersedes: corrected.id, overrideDecisionId: decision.id });
  expect(override.id).toBeDefined();
  expect(p.project('task')).toMatchObject({
    sources: expect.arrayContaining([
      expect.objectContaining({ id: versionA, hash: 'A' }),
      expect.objectContaining({ id: versionB, hash: 'B' }),
    ]),
    compliance: expect.arrayContaining([
      expect.objectContaining({ id: override.id, sourceVersionId: versionA, execution: 'run-1', brief_revision: 'r1', exposureId: exposureA, actionId: actionA, submittedBy: 'human', assessor: 'peer', verdict: 'valid_override' }),
      expect.objectContaining({ id: rerun.id, sourceVersionId: versionB, execution: 'run-2', brief_revision: 'r2', verdict: 'compliant' }),
    ]),
  });
  expect(p.project('task').compliance).toHaveLength(2);
});
it('records first OMP prompt once for operator only without dispatch authority, across reconnect and later prompts', async () => {
  const payload = { sessionId: 'session-one', terminalId: 't1zh', prompt: 'Review deployment safety with token=supersecret' };
  const unprivileged = await raw(); await until(() => unprivileged.messages.some(m => m.family === 'hello'));
  expect(unprivileged.messages[0]!.payload).toEqual(expect.objectContaining({ permissions: expect.not.arrayContaining(['task.intake']) }));
  unprivileged.send('task.intake', payload);
  await until(() => unprivileged.messages.some(m => m.family === 'error'));
  expect(unprivileged.messages.at(-1)!.payload).toEqual({ code: 'FORBIDDEN_FAMILY' });
  expect(journal.webSnapshot().tasks).toEqual([]);
  const operatorToken = 'b'.repeat(64);
  writeFileSync(path.join(dir, OPERATOR_CREDENTIAL_FILE), JSON.stringify({ principal: 'operator', token: operatorToken }), { mode: 0o600 });
  await gateway.close(); gateway = new Gateway(socketPath, journal, limits); await gateway.start();
  const c = await raw(operatorToken); await until(() => c.messages.some(m => m.family === 'hello'));
  expect(c.messages[0]!.payload).toEqual(expect.objectContaining({ permissions: expect.arrayContaining(['task.intake']) }));
  c.send('task.intake', payload);
  await until(() => c.messages.some(m => m.family === 'command.result'));
  const result = c.messages.find(m => m.family === 'command.result')!.payload;
  expect(result).toEqual({ taskId: expect.stringMatching(/^KZ-OMP-/) });
  if (!result || typeof result !== 'object' || !('taskId' in result) || typeof result.taskId !== 'string') throw new Error('Missing task ID');
  const taskId = result.taskId;
  const d = await raw(operatorToken); await until(() => d.messages.some(m => m.family === 'hello'));
  d.send('task.intake', { ...payload, prompt: 'Unrelated second prompt' });
  await until(() => d.messages.some(m => m.family === 'command.result'));
  expect(d.messages.find(m => m.family === 'command.result')!.payload).toEqual({ taskId });
  const snapshot = journal.webSnapshot();
  expect(snapshot.tasks).toContainEqual({ id: taskId, workflow_id: expect.any(String), state: 'intake', brief_revision: 'r1', accepting_lead: null });
  expect(snapshot.rooms).toContainEqual(expect.objectContaining({ task_id: taskId, coordinator_id: null }));
  expect(snapshot.details.contracts).toContainEqual(expect.objectContaining({ task_id: taskId, contract: expect.objectContaining({ objective: 'Review deployment safety with token=[REDACTED]' }) }));
  expect(JSON.stringify(snapshot)).not.toContain('supersecret');
  const db = new DatabaseSync(path.join(dir, 'db'));
  const stored = db.prepare('SELECT contract FROM task_contracts WHERE task_id=?').get(taskId);
  expect(stored?.contract).toContain('token=[REDACTED]');
  expect(stored?.contract).not.toContain('supersecret');
  expect(db.prepare('SELECT count(*) AS n FROM policy_grants').get()!.n).toBe(0);
  expect(db.prepare('SELECT count(*) AS n FROM provider_sessions').get()!.n).toBe(0);
  db.close();
});
it('snapshots and replays in journal order, reconnects from applied cursor without leaking credentials', async () => {
  ingest(1); ingest(2);
  const messages: Envelope[] = [];
  const client = new LocalClient(socketPath, 'reader', m => messages.push(m), limits); clients.push(client);
  await client.open(); client.send('snapshot.request', { aggregateId: 'a' });
  await until(() => messages.some(m => m.family === 'snapshot.response'));
  expect(messages.find(m => m.family === 'snapshot.response')!.payload).toEqual({ aggregateId: 'a', watermark: 2, snapshot: { version: 2, state: { n: 2, coreToken: '[REDACTED]' } } });
  client.subscribe(0); await until(() => messages.filter(m => m.family === 'event.publish').length === 2);
  expect(messages.filter(m => m.family === 'event.publish').map(m => (m.payload as { cursor: number }).cursor)).toEqual([1, 2]);
  expect(JSON.stringify(messages)).not.toContain('private');
  client.applied(2); client.close();
  ingest(3); await client.open();
  await until(() => messages.filter(m => m.family === 'event.publish').length === 3);
  expect((messages.filter(m => m.family === 'event.publish').at(-1)!.payload as { cursor: number }).cursor).toBe(3);
});
it('rejects cursor beyond history, malformed frames, and oversized fragmented frames', async () => {
  const c = await raw(); await until(() => c.messages.length > 0); c.send('subscribe', { after: 5 });
  await until(() => c.messages.some(m => m.family === 'error'));
  expect(c.messages.at(-1)!.payload).toEqual({ code: 'CURSOR_INVALID' });
  for (const frame of ['{bad}\n', 'x'.repeat(65537)]) {
    const d = await raw(); await until(() => d.messages.length > 0); d.socket.write(frame);
    await until(() => d.messages.some(m => m.family === 'error'));
  }
  const frames = new Frames(5); frames.push(Buffer.from('123'), () => {});
  expect(() => frames.push(Buffer.from('456'), () => {})).toThrow('FRAME_TOO_LARGE');
});
it('refuses insecure token/directory paths and existing socket path without deleting it', async () => {
  chmodSync(gateway.tokenFile, 0o644); expect(() => readLocalToken(gateway.tokenFile)).toThrow('PERMISSION_DENIED');
  await gateway.close(); writeFileSync(socketPath, 'owned by someone else');
  await expect(new Gateway(socketPath, journal, limits).start()).rejects.toThrow('SOCKET_EXISTS');
  chmodSync(dir, 0o755);
  await expect(new Gateway(path.join(dir, 'other'), journal, limits).start()).rejects.toThrow();
  chmodSync(dir, 0o700);
});
it('expires unauthenticated and silent connections, enforces queue and client bounds', async () => {
  const c = await raw(); await until(() => c.messages.length > 0);
  await until(() => c.socket.destroyed);
  await gateway.close(); gateway = new Gateway(socketPath, journal, { ...limits, maxQueueBytes: 1024, maxClients: 1 }); await gateway.start();
  const first = await raw(); await until(() => first.messages.length > 0);
  const second = createConnection(socketPath); sockets.push(second); second.on('error', () => {});
  await until(() => second.destroyed);
  ingest(1);
  // Oversized response cannot fit the bounded output queue, so disconnect rather than silently dropping it.
  journal.ingest({ id: 'large', aggregateId: 'large', aggregateSequence: 1, sourceId: 's', connectionEpoch: 'c', lifetime: 'l', observedAt: new Date().toISOString(), payloadVersion: 1, payload: { text: 'x'.repeat(2000) } }, { version: 1, state: {} });
  first.send('subscribe', { after: 1 }); await until(() => first.socket.destroyed);
  expect(first.messages.some(m => m.family === 'event.publish')).toBe(false);
});

it('accepts observed interactive OMP telemetry from operator only and never creates dispatch authority', async () => {
  const { taskId } = journal.intakeOmpTask('session-observe', 'Review deployment');
  const event = {
    kind: 'session', sessionId: 'session-observe', epoch: 'epoch-1', sequence: 1,
    observedAt: '2026-12-24T10:00:00.000Z', cwd: dir, terminalId: 'term-1', pid: 42,
  };
  const unprivileged = await raw();
  await until(() => unprivileged.messages.some(m => m.family === 'hello'));
  expect(unprivileged.messages[0]!.payload).toEqual(expect.objectContaining({
    permissions: expect.not.arrayContaining(['task.observe']),
  }));
  unprivileged.send('task.observe', event);
  await until(() => unprivileged.messages.some(m => m.family === 'error'));
  expect(unprivileged.messages.at(-1)!.payload).toEqual({ code: 'FORBIDDEN_FAMILY' });

  const operatorToken = 'c'.repeat(64);
  writeFileSync(path.join(dir, OPERATOR_CREDENTIAL_FILE), JSON.stringify({ principal: 'operator', token: operatorToken }), { mode: 0o600 });
  await gateway.close(); gateway = new Gateway(socketPath, journal, limits); await gateway.start();
  const operator = await raw(operatorToken);
  await until(() => operator.messages.some(m => m.family === 'hello'));
  expect(operator.messages[0]!.payload).toEqual(expect.objectContaining({
    permissions: expect.arrayContaining(['task.observe']),
  }));
  const replies = () => operator.messages.filter(m => m.family === 'command.result' || m.family === 'error');
  operator.send('task.observe', event);
  await until(() => replies().length > 0);
  expect(replies().at(-1)!.payload).toEqual({ recorded: true, taskId, status: 'recorded' });
  operator.send('task.observe', event);
  await until(() => replies().length > 1);
  expect(replies().at(-1)!.payload).toEqual({ recorded: false, taskId, status: 'recorded' });
  operator.send('task.observe', { ...event, sessionId: 'no-such-session' });
  await until(() => replies().length > 2);
  expect(replies().at(-1)!.payload).toEqual(expect.objectContaining({
    code: 'OBSERVATION_REFUSED', message: expect.stringContaining('intake task required'),
  }));
  operator.send('task.observe', { ...event, kind: 'unknown' });
  await until(() => replies().length > 3);
  expect(replies().at(-1)!.payload).toEqual({ code: 'OBSERVATION_REFUSED' });
  operator.send('task.observe', {
    kind: 'turn_end', sessionId: 'session-observe', epoch: 'epoch-1', sequence: 2,
    observedAt: '2026-12-24T10:00:01.000Z', run: 1,
  });
  await until(() => replies().length > 4);
  expect(replies().at(-1)!.payload).toEqual({ recorded: true, taskId, status: 'recorded' });
  const snapshot = journal.webSnapshot() as unknown as {
    tasks: { id: string; state: string }[];
    rooms: { coordinator_id: string | null }[];
    decisions: unknown[];
    details: { acceptance: unknown[] };
  };
  expect(snapshot.tasks).toContainEqual(expect.objectContaining({ id: taskId, state: 'intake' }));
  expect(snapshot.rooms[0]!.coordinator_id).toBeNull();
  expect(snapshot.decisions).toEqual([]);
  expect(snapshot.details.acceptance).toEqual([]);
});
