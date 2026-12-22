import {describe,expect,it} from "vitest";
import {parseSig,formatSig,parseInstructionGraphExtension,importCanonicalCourse,projectCanonicalCourse,
  calculateTotalUnits,FhirPeriodUnit,nextDueDosesDetailed,toFhirR5Dosages} from "../src/index";
const SCT="http://snomed.info/sct";
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
const normal=(wire:Parameters<typeof formatSig>[0],locale="en")=>formatSig(wire,"long",{locale,realizationMode:"normalized"});

describe("counted medication-situation advice",()=>{
  it.each([
    ["Take 1 tablet daily. If you miss 2 or more consecutive contraceptive pills, take the most recent missed pill immediately, discard the other missed pills, and use condoms for 7 days.","missed-contraceptive-pill","315604002","other-missed-tablets",true],
    ["หากลืมยาเม็ดฮอร์โมนตั้งแต่ 2 เม็ดติดต่อกัน ให้กินเม็ดที่ลืมล่าสุดทันที ทิ้งเม็ดที่ลืมก่อนหน้านั้น ใช้ถุงยางอนามัยเป็นเวลา 7 วัน.","missed-hormone-tablet","1269470004","earlier-missed-tablets",false]
  ] as const)("retains the antecedent count and all recovery action scopes: %s",(source,concept,code,discard,hasRegimen)=>{
    const p=parseSig(source),c=p.meta.canonical.clauses[0];
    expect(p.meta.canonical.clauses).toHaveLength(1);
    expect(c.dose?.value).toBe(hasRegimen?1:undefined);
    expect(c.schedule?.frequency).toBe(hasRegimen?1:undefined);
    expect(c.schedule?.duration).toBeUndefined();
    expect(c.prn?.enabled).not.toBe(true);
    expect(c.clinicalAdjuncts?.condition).toBeUndefined();
    const verify=(g:ReturnType<typeof parseInstructionGraphExtension>)=>{
      expect(g?.actions.map(a=>a.predicate.lemma)).toEqual(["take","discard","use"]);
      expect(g!.actions[0].args).toMatchObject([
        {role:"object",conceptId:"latest-missed-tablet"},
        {role:"time",conceptId:"immediacy",coding:{system:SCT,code:"88694003"}}
      ]);
      expect(g!.actions[1].args[0]).toMatchObject({role:"object",conceptId:discard});
      expect(g!.actions.slice(1).some(action=>action.args.some(argument=>argument.conceptId==="immediacy"))).toBe(false);
      expect(g!.actions[2].args.find(a=>a.conceptId==="condom")).toMatchObject({coding:{system:SCT,code:"706506000"}});
      expect(g!.actions[2].args.find(a=>a.role==="duration")?.quantity).toMatchObject({value:7,unit:"d"});
      const guards=g!.relations!.filter(r=>r.kind==="if");
      expect(guards.map(r=>r.toActionIndex).sort()).toEqual([0,1,2]);
      for(const guard of guards){
        expect(guard.condition).toMatchObject({conceptId:concept,role:"condition",quantity:{value:2,unit:"tab",comparator:">="}});
        if(!guard.condition || "operator" in guard.condition) throw Error("Expected a counted situation");
        expect(guard.condition.coding).toBeUndefined();
        expect(guard.condition.components?.find(x=>x.role==="head")?.coding).toMatchObject({system:SCT,code});
        expect(guard.condition.components?.some(x=>x.text==="consecutive")).toBe(true);
        if(!hasRegimen)expect(guard.condition.components?.some(x=>x.coding?.code==="22091006")).toBe(true);
      }
      expect(g!.relations!.filter(r=>r.fromActionIndex!==undefined).map(r=>[r.kind,r.fromActionIndex,r.toActionIndex])).toEqual([]);
    };
    verify(c.instructionGraph);
    const r6=clone(p.fhirNext);
    const query={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",limit:2};
    for(const wire of [clone(p.meta.canonical.course!),clone(p.fhir),r6,clone(toFhirR5Dosages(r6))]){
      const en=normal(wire),th=normal(wire,"th");
      expect(en.match(/if you miss/gi)).toHaveLength(1);
      expect(en).not.toMatch(/; then|; If/iu);
      expect(en).toContain("take the most recent missed pill immediately, discard");
      expect(en).toMatch(/and use condoms? for 7 days/);
      expect(th.match(/(?:หาก|ถ้า)ลืม/g)).toHaveLength(1);
      const course=importCanonicalCourse(wire);
      const measured=course.stages.flatMap(stage=>stage.administrations).filter(member=>member.amounts?.length);
      const due=nextDueDosesDetailed(wire,query);
      const supply={...query,dosage:wire,durationValue:2,durationUnit:FhirPeriodUnit.Day};
      if(hasRegimen){
        expect(measured).toHaveLength(1);
        expect(measured[0].amounts?.[0].quantity).toMatchObject({value:1,unit:"tab"});
        expect(measured[0].schedule?.recurrence).toMatchObject({frequency:1,period:1,periodUnit:"d"});
        expect(due.map(dose=>[dose.time.slice(0,10),dose.administration.amounts?.[0].quantity?.value]))
          .toEqual([["2027-01-04",1],["2027-01-05",1]]);
        expect(calculateTotalUnits(supply)).toMatchObject({totalUnits:2,unit:"tab"});
      }else{
        expect(measured).toEqual([]);
        expect(due).toEqual([]);
        try { expect(calculateTotalUnits(supply).totalUnits).toBe(0); }
        catch(error) { expect(error).toMatchObject({code:"missing-dose"}); }
      }
      const projected=projectCanonicalCourse(course);
      verify(parseInstructionGraphExtension(projected.fhir[0].extension));
      verify(parseInstructionGraphExtension(projected.fhirNext.step?.[0]?.component[0]?.extension));
    }
  });
  it("retains the standing daily dose when a separate one-pill observation precedes two recovery actions",()=>{
    const p=parseSig("Take 1 tablet orally at the same time every day. หากลืมกินยาเม็ดฮอร์โมน 1 เม็ด ให้กินทันทีที่นึกได้ แล้วกินเม็ดถัดไปตามเวลาปกติ.");
    const c=p.meta.canonical.clauses[0],g=c.instructionGraph!;
    expect(p.meta.canonical.clauses).toHaveLength(1);
    expect(c.dose).toMatchObject({value:1,unit:"tab"});
    expect(c.schedule?.frequency).toBe(1);
    expect(c.prn?.enabled).not.toBe(true);
    expect(g.actions.map(a=>a.predicate.lemma)).toEqual(["take","take"]);
    expect(g.actions[0].args[0]).toMatchObject({role:"time",conceptId:"remembered-dose-time"});
    expect(g.actions[1].args).toMatchObject([{role:"object",conceptId:"next-medication-tablet"},{role:"time",conceptId:"usual-regimen-time"}]);
    expect(g.relations?.filter(r=>r.kind==="if").map(r=>r.toActionIndex).sort()).toEqual([0,1]);
    expect(g.relations?.find(r=>r.kind==="if")?.condition).toMatchObject({conceptId:"missed-hormone-tablet",quantity:{value:1,unit:"tab"}});
    for(const wire of [clone(p.fhir),clone(p.fhirNext)]){
      const en=normal(wire);
      expect(en.match(/if you miss/gi)).toHaveLength(1);
      expect(en).toContain("take as soon as you remember, then take the next pill at the usual time");
    }
  });
  it("keeps an authored action alternative under one counted condition",()=>{
    const source="Take 1 tablet daily. If you miss 2 doses, call your doctor, or consult your prescriber.";
    const parsed=parseSig(source);
    for(const input of [parsed.meta.canonical.course!,clone(parsed.fhir),clone(parsed.fhirNext)]) {
      const before=JSON.stringify(input), course=importCanonicalCourse(input);
      const graph=course.stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.actions.map(action=>action.predicate.lemma)).toEqual(["call","consult"]);
      expect(graph?.relations?.filter(relation=>relation.kind==="if").map(relation=>relation.toActionIndex)).toEqual([0,1]);
      const en=normal(course);
      expect(en.match(/if you miss/giu)).toHaveLength(1);
      expect(en).toMatch(/call[^.]+ or consult/iu);
      expect(en).not.toMatch(/call[^.]+ and consult/iu);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it("keeps a count of doses distinct from a count of tablets",()=>{
    const p=parseSig("Take 1 tablet daily. If you miss 2 doses, consult a doctor.");
    const c=p.meta.canonical.clauses[0];
    expect(c.dose?.value).toBe(1);
    expect(c.schedule?.frequency).toBe(1);
    expect(c.clinicalAdjuncts?.condition).toBeUndefined();
    const guard=c.instructionGraph?.relations?.find(r=>r.kind==="if");
    expect(guard?.condition).toMatchObject({conceptId:"missed-medication-dose",quantity:{value:2,unit:"dose"}});
    expect(normal(clone(p.fhirNext),"th")).toContain("ลืมยา 2 ครั้ง");
  });
  it("does not reinterpret an ordinary prescribed two-tablet dose as a missed-dose observation",()=>{
    const p=parseSig("Take 2 tablets orally once daily.");
    expect(p.meta.canonical.clauses[0].dose).toMatchObject({value:2,unit:"tab"});
    expect(p.meta.canonical.clauses[0].schedule?.frequency).toBe(1);
    expect(p.meta.canonical.clauses[0].instructionGraph?.relations?.filter(r=>r.kind==="if")??[]).toHaveLength(0);
  });
});
