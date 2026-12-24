import {describe,expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../src";
const q={from:"2026-01-05T00:00:00Z",orderedAt:"2026-01-05T00:00:00Z",durationValue:3,durationUnit:"d" as const,timeZone:"UTC",limit:4};
function forms(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];}
function* derivations(text:string){const parsed=parseSig(text); for(const wire of forms(parsed)){
  yield wire;
  for(const locale of ["en","th"] as const){ const label=formatSig(wire,"long",{locale,realizationMode:"normalized"});
    yield* forms(parseSig(label,{locale})); }}}
describe("original numeric period total and divisor",()=>{
  it.each([["Take 600 mg daily in 3 equal divided doses",1800],["Take 600 mg/day in three divided doses",1800],["รับประทาน 600 มก. ต่อวัน แบ่งเป็น 3 ครั้ง",1800],
    ["Give 100 mg at noon. Give 600 mg in 3 divided doses daily",2100],
    ["Give 600 mg in 3 divided doses daily. Give 100 mg at noon",2100]] as const)("conserves the original owner's amount: %s",(text,total)=>{
    for(const wire of derivations(text)){
      const members=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations);
      const divided=members.find(m=>m.amounts?.some(a=>a.quantity?.value===200&&a.quantity.unit==="mg"));
      expect(divided?.schedule?.recurrence).toMatchObject({frequency:3,period:1,periodUnit:"d"});
      if(total===2100)expect(members.some(m=>m.amounts?.some(a=>a.quantity?.value===100)&&m!==divided)).toBe(true);
      expect(calculateTotalUnits({...q,dosage:wire})).toMatchObject({totalUnits:total,unit:"mg"});
      expect(nextDueDoses(wire,q)).toEqual((total===1800?["05T08:00","05T14:00","05T20:00","06T08:00"]:["05T08:00","05T12:00","05T14:00","05T20:00"]).map(v=>"2026-01-"+v+":00+00:00"));
    }
  });
  it("apportions both authored bounds without replacing a range with a scalar",()=>{
    for(const wire of derivations("Take 300-600 mg/day in two divided doses")){
      const members=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations);
      expect(members.some(m=>m.schedule?.recurrence?.frequency===2&&m.amounts?.some(a=>
        a.range?.low?.value===150 && a.range.high?.value===300 && a.range.low.unit==="mg" && a.range.high.unit==="mg"))).toBe(true);
    }
  });
  it("conserves mg/kg per original 24 hours without inventing a patient weight",()=>{
    for(const wire of derivations("Give 10 mg/kg/24h PO divided into 2 doses")){
      const rows=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations);
      expect(rows.some(r=>r.amounts?.some(a=>a.quantity?.value===5&&a.quantity.unit==="mg/kg")&&
        r.schedule?.recurrence?.frequency===2&&r.schedule.recurrence.period===24&&r.schedule.recurrence.periodUnit==="h")).toBe(true);
    }
  });
  it("allows a single authored daily administration without a competing divisor or alternative",()=>{
    for(const wire of derivations("Take 600 mg/day")) {
      expect(calculateTotalUnits({...q,dosage:wire})).toMatchObject({totalUnits:1800,unit:"mg"});
      expect(nextDueDoses(wire,{...q,limit:2})).toEqual(["2026-01-05T09:00:00+00:00","2026-01-06T09:00:00+00:00"]);
    }
  });
  it.each(["Take 600 mg daily in two or three divided doses","Take 600 mg q6-8h in 3 divided doses","Mix 600 mg/day in 3 divided doses","Do not take 600 mg/day in 3 divided doses"])("keeps unallocated original amount for review, not a scalar or infusion: %s",text=>{
    for(const wire of derivations(text)){const members=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations);
      expect(members.some(m=>m.amounts?.some(a=>a.quantity?.value!==undefined||a.rateRatio!==undefined||a.rateQuantity!==undefined))).toBe(false);
      expect(nextDueDoses(wire,q)).toEqual([]);
      expect(formatSig(wire,"long",{locale:"en",realizationMode:"normalized"})).toContain("600");
    }
  });
});
