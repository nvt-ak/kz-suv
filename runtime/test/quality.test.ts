import { afterEach, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Journal } from "../src/persistence/journal.js";
import type { Decision, Finding } from "../src/persistence/quality.js";
const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach(d => rmSync(d,{recursive:true,force:true})));
function setup() {
 const d = mkdtempSync(join(tmpdir(),"kz-quality-")); dirs.push(d);
 const j = new Journal({file:join(d,"db"),busyTimeoutMs:100});
 j.createDispatchTask("workflow","task","room","r1","lead"); return j;
}
const base = {task:"task",briefRevision:"r1",candidate:"candidate-a",source:"review",evidence:"verified test",observedAt:"2026-12-22T00:00:00Z",coverage:"observed" as const};
const defect: Finding = {...base,incident:"incident-1",kind:"defect",requirement:"journal invariant",detectionPhase:"pre-release",observedImpact:"no user impact",introduced:"pre_existing",escaped:false};
const decision = (subject:string, fields: Partial<Decision> = {}): Decision => ({...base,subject,kind:"finding",status:"confirmed",actor:"lead",rationale:"verified failing test",impact:"no user impact",severity:"S2",...fields});
it("deduplicates repeated findings by incident and rejection by decision, without equating review with bug-free",() => {
 const j = setup();
 const a = j.quality.finding(defect); const b = j.quality.finding({...defect,evidence:"second review"});
 expect(() => j.quality.decision(decision(a,{actor:"author"}))).toThrow("Named accepting Lead");
 j.quality.decision(decision(a)); j.quality.decision(decision(b));
 const reject = j.quality.decision({...decision("submission-1"),kind:"rejection",remediation:"repair invariant"});
 expect(() => j.quality.decision({...decision("submission-1"),kind:"rejection",remediation:"repair invariant"})).toThrow();
 expect(j.quality.rebuild("task")).toMatchObject({confirmedDefects:2,confirmedIncidents:1,rejectionDecisions:1,severity:{S2:1},bugFree:null});
 j.quality.decision({...decision("submission-1"),kind:"rejection",remediation:"repair invariant",evidence:"corrected evidence"},reject);
 expect(j.quality.rebuild("task").rejectionDecisions).toBe(1);
 j.close();
});
it("retains corrections, disputed and dismissed findings, and does not retroactively blame revised briefs",() => {
 const j=setup();
 const old=j.quality.finding({...defect,kind:"deviation",requirement:"brief r1",requirementSource:"human brief",operativeAt:"2026-12-21",cause:"human_change"});
 const proposed=j.quality.decision(decision(old,{status:"proposed",severity:undefined,impact:undefined}));
 const disputed=j.quality.decision(decision(old,{status:"disputed",severity:undefined,impact:undefined,dissent:"Human changed brief"}),proposed);
 expect(j.quality.rebuild("task").confirmedIncidents).toBe(0);
 j.quality.decision(decision(old,{status:"dismissed",severity:undefined,impact:undefined}),disputed);
 expect(j.quality.rebuild("task").confirmedDefects).toBe(0);
 expect(() => j.quality.decision(decision(old,{status:"confirmed"}))).toThrow();
 expect(j.quality.rebuild("task").decisions).toHaveLength(1);
 j.close();
});
it("returns unknown coverage when quality ledger is empty", () => {
 const j=setup();
 expect(j.quality.rebuild("task").coverage).toBe("unknown");
 j.close();
});
it("projects retained quality observations separately from findings and decisions", () => {
 const j=setup();
 j.quality.observation(base);
 expect(j.quality.rebuild("task")).toMatchObject({
  observations:[{source:"review",coverage:"observed"}], findings:[], decisions:[], coverage:"observed",
 });
 j.close();
});
it("separates unknown impact, detection phase, pre-existing from escaped and records observation history",() => {
 const j=setup();
 const observation=j.quality.observation(base);
 j.quality.observation({...base,evidence:"corrected source"},observation);
 const first=j.quality.finding(defect);
 expect(() => j.quality.decision(decision(first,{impact:"unknown"}))).toThrow();
 j.quality.decision(decision(first,{severity:undefined,impact:undefined,status:"proposed",coverage:"unknown"}));
 const second=j.quality.finding({...defect,incident:"incident-2",introduced:"regression",escaped:true,detectionPhase:"post-release",observedImpact:"user interruption"});
 j.quality.decision(decision(second,{severity:"S3",impact:"user interruption"}));
 expect(j.quality.rebuild("task")).toMatchObject({confirmedDefects:1,confirmedIncidents:1,severity:{S3:1},bugFree:null});
 j.close();
});
