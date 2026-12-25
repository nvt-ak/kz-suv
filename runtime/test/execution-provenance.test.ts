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
it("T41 and T43: exposure, claim and assessment remain distinct; override is not violation",() => {
 const j=setup(), p=j.executionProvenance;
 p.record({...base,kind:"source",subject:"skill-1",instructionKind:"skill",reference:"skill://review",hash:"sha256:abc",scope:"task"});
 p.record({...base,kind:"exposure",subject:"loaded-1",instruction:"skill-1",level:"loaded"});
 p.record({...base,kind:"claim",subject:"claim-1",instruction:"skill-1",action:"candidate-a"});
 p.record({...base,kind:"compliance",subject:"compliance-1",instruction:"skill-1",obligation:"follow rule",action:"candidate-a",assessor:"lead",rationale:"higher priority instruction",decision:"confirmed",verdict:"valid_override",precedenceEvidence:"brief r1"});
 p.record({...base,kind:"effectiveness",subject:"effect-1",instruction:"skill-1",outcome:"task succeeded",assessor:"lead",method:"observation",sampleSize:1,cohort:"single task",verdict:"association",rationale:"skill was loaded",uncertainty:"no causal evaluation"});
 expect(p.project("task")).toMatchObject({exposures:[{level:"loaded"}],claims:[{action:"candidate-a"}],compliance:[{verdict:"valid_override"}],effectiveness:[{verdict:"association"}]});
 expect(() => p.record({...base,kind:"compliance",subject:"bad",instruction:"skill-1",obligation:"rule",action:"candidate-a",assessor:"lead",rationale:"none",decision:"confirmed",verdict:"violation"})).toThrow();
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
