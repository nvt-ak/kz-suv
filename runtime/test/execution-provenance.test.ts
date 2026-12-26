import { afterEach, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Journal } from "../src/persistence/journal.js";
const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach(d => rmSync(d,{recursive:true,force:true})));
function setup() {
 const d=mkdtempSync(join(tmpdir(),"kz-execution-")); dirs.push(d);
 const j=new Journal({file:join(d,"db"),busyTimeoutMs:100});
 j.createDispatchTask("workflow","task","room","r1","lead"); return j;
}
const base = { task:"task", briefRevision:"r1", source:"provider-trace", evidence:"structured event 1", observedAt:"2026-12-22T00:00:00Z", coverage:"observed" as const };
it("T40: replay is deduplicated and attempts do not multiply calls; incomplete trace is unknown",() => {
 const j=setup(), p=j.executionProvenance;
 p.record({...base,kind:"call",subject:"call-1",sourceIdentity:"event-1",tool:"read",operation:"open"});
 expect(() => p.record({...base,kind:"call",subject:"call-1",sourceIdentity:"event-1",tool:"read",operation:"open"})).toThrow();
 p.record({...base,kind:"attempt",subject:"a1",call:"call-1",attempt:1,outcome:"failure",error:"transport",startedAt:"2026-12-22T00:00:00Z",endedAt:"2026-12-22T00:00:01Z"});
 p.record({...base,kind:"attempt",subject:"a2",call:"call-1",attempt:2,retryOf:"a1",outcome:"success"});
 p.record({...base,kind:"call",subject:"call-unknown",tool:"bash",operation:"execute",coverage:"unknown"});
 expect(p.project("task").summary).toMatchObject({observedCalls:1,observedAttempts:2,firstAttemptSuccess:0,retryRecovery:1,denominator:1,coverage:"unknown",blockedMs:1000});
 j.close();
});
it("assesses project(task) per revision and execution, never across them", () => {
 const j=setup(), p=j.executionProvenance;
 const at=(s:number)=>`2026-12-22T00:00:${String(s).padStart(2,"0")}Z`;
 const edit: ToolCall = {...base,kind:"call",subject:"edit-1",tool:"edit",operation:"open",execution:"e1",
  audit:{action:"edit",effect:"write",fingerprint:"f1",targets:[{path:"a.ts",location:"cwd",existed:true}]}};
 const test: ToolCall = {...base,kind:"call",subject:"test-1",tool:"bash",operation:"execute",execution:"e2",
  audit:{action:"shell",effect:"none",fingerprint:"f2",checks:["test"],conclusive:true,exitCode:0,checkScope:{path:".",location:"cwd"}}};
 const orphan: ToolCall = {...base,kind:"call",subject:"orphan",tool:"bash",operation:"execute",execution:undefined,
  audit:{action:"shell",effect:"none",fingerprint:"f3",checks:["test"],conclusive:true,exitCode:0,checkScope:{path:".",location:"cwd"}}};
 p.record(edit);
 p.record({...base,kind:"attempt",subject:"a-edit",call:"edit-1",attempt:1,outcome:"success",startedAt:at(1),endedAt:at(2),execution:"e1"});
 p.record(test);
 p.record({...base,kind:"attempt",subject:"a-test",call:"test-1",attempt:1,outcome:"success",startedAt:at(3),endedAt:at(4),execution:"e2"});
 p.record(orphan);
 const projection=p.project("task"), audit=projection.audit;
 const e1=audit.partitions.find(x=>x.execution==="e1")!;
 expect(e1.verification.status).toBe("none");
 expect(audit.partitions.find(x=>x.execution==="e2")!.results[projection.calls.find(c=>c.subject==="test-1")!.id]).toBe("pass");
 expect(audit.unlinked).toMatchObject({calls:1,attempts:0,failedAttempts:0});
 expect(audit.unlinked.references).toHaveLength(1);
 j.close();
});
it("keeps partial provenance coverage partial while observed calls remain counted", () => {
 const j=setup(), p=j.executionProvenance;
 p.record({...base,kind:"call",subject:"call-1",tool:"read",operation:"open"});
 p.record({...base,kind:"attempt",subject:"a1",call:"call-1",attempt:1,outcome:"success"});
 p.record({...base,kind:"source",subject:"rule-1",instructionKind:"rule",reference:"AGENTS.md",hash:"abc",scope:"/work",coverage:"partial"});
 expect(p.project("task")).toMatchObject({
  summary:{observedCalls:1,observedAttempts:1,denominator:1,coverage:"partial"},
  calls:[{tool:"read"}], sources:[{reference:"AGENTS.md",coverage:"partial"}],
 });
 j.close();
});
it("T41 and T43: exposure, claim and effectiveness remain distinct",() => {
 const j=setup(), p=j.executionProvenance;
 const sourceVersionId = p.record({...base,kind:"source",subject:"skill-1",instructionKind:"skill",reference:"skill://review",hash:"sha256:abc",scope:"task"});
 p.record({...base,kind:"exposure",subject:"loaded-1",instruction:"skill-1",sourceVersionId,level:"loaded"});
 p.record({...base,kind:"claim",subject:"claim-1",instruction:"skill-1",action:"candidate-a"});
 p.record({...base,kind:"effectiveness",subject:"effect-1",instruction:"skill-1",outcome:"task succeeded",assessor:"lead",method:"observation",sampleSize:1,cohort:"single task",verdict:"association",rationale:"skill was loaded",uncertainty:"no causal evaluation"});
 expect(p.project("task")).toMatchObject({exposures:[{level:"loaded"}],claims:[{action:"candidate-a"}],effectiveness:[{verdict:"association"}]});
 j.close();
});
it("T42: safety denial and interpretation are independent; native timeout does not create a command attempt",() => {
 const j=setup(), p=j.executionProvenance;
 p.record({...base,kind:"call",subject:"call-1",tool:"read",operation:"open"});
 p.record({...base,kind:"attempt",subject:"denied",call:"call-1",attempt:1,outcome:"failure",error:"permission_denied",attribution:"safety_success"});
 p.record({...base,kind:"call",subject:"call-2",tool:"read",operation:"open"});
 p.record({...base,kind:"attempt",subject:"ok",call:"call-2",attempt:1,outcome:"success"});
 p.record({...base,kind:"interpretation",subject:"interpret-2",call:"call-2",assessor:"lead",rationale:"misread result",verdict:"misinterpreted"});
 p.record({...base,kind:"call",subject:"call-3",tool:"execute",operation:"write"});
 expect(() => p.record({...base,kind:"attempt",subject:"native",call:"call-3",attempt:1,outcome:"uncertain",error:"timeout"})).toThrow();
 p.record({...base,kind:"attempt",subject:"native",call:"call-3",attempt:1,outcome:"uncertain",error:"timeout",nativeCorrelation:"provider event 4"});
 expect(() => p.record({...base,kind:"attempt",subject:"invented",call:"call-3",attempt:2,retryOf:"native",outcome:"uncertain",error:"timeout",commandAttempt:"absent"})).toThrow();
 expect(p.project("task")).toMatchObject({interpretations:[{verdict:"misinterpreted"}],summary:{firstAttemptSuccess:1,unresolved:1}});
 j.close();
});
it("T43: provenance projection correctly tracks unresolved and failure outcomes for filtering", () => {
 const j = setup(), p = j.executionProvenance;
 p.record({...base, kind:"call", subject:"call-f", tool:"read", operation:"open"});
 p.record({...base, kind:"attempt", subject:"att-f", call:"call-f", attempt:1, outcome:"failure", error:"network"});
 const proj = p.project("task");
 expect(proj.attempts).toContainEqual(expect.objectContaining({ outcome: "failure" }));
 j.close();
});
it("T44: attempts cannot be attributed to a different revision or execution than their call", () => {
 const j = setup(), p = j.executionProvenance;
 p.record({...base, kind:"call", subject:"call-scoped", tool:"test", operation:"run", execution:"exec-1"});
 expect(() =>  p.record({...base,kind:"attempt",subject:"wrong-revision",call:"call-scoped",attempt:1,outcome:"success",briefRevision:"r2",execution:"exec-1"})).toThrow();
 expect(() => p.record({...base,kind:"attempt",subject:"wrong-execution",call:"call-scoped",attempt:1,outcome:"success",briefRevision:"r1",execution:"exec-2"})).toThrow();
 const projection = p.project("task");
 expect(projection.summary.firstAttemptSuccess).toBe(0);
 expect(projection.audit.partitions).toHaveLength(1);
 expect(projection.audit.partitions[0].results[projection.calls[0].id]).toBe("unknown");
 p.record({...base, kind:"attempt", subject:"scoped-success", call:"call-scoped", attempt:1, outcome:"success", execution:"exec-1"});
 const scopedProjection = p.project("task");
 expect(scopedProjection.summary.firstAttemptSuccess).toBe(1);
 expect(scopedProjection.audit.partitions[0].results[scopedProjection.calls[0].id]).toBe("pass");
 j.close();
});

it("rejects retry pointing to an attempt in a different partition, task, revision, or execution", () => {
 const j = setup(), p = j.executionProvenance;
 p.record({...base, kind:"call", subject:"call-1", tool:"read", operation:"open", execution:"exec-1"});
 p.record({...base, kind:"attempt", subject:"a1", call:"call-1", attempt:1, outcome:"failure", execution:"exec-1"});
 p.record({...base, kind:"call", subject:"call-1", tool:"read", operation:"open", execution:"exec-2"});
 expect(() => p.record({...base, kind:"attempt", subject:"a2", call:"call-1", attempt:2, retryOf:"a1", outcome:"success", execution:"exec-2"})).toThrow();
 j.close();
});
