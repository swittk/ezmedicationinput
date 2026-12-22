import { calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages,
  type ParseOptions } from "../src";
import { expect, it } from "vitest";

const query = {orderedAt:"2027-04-10",from:"2027-04-10",timeZone:"UTC",durationValue:7,
  durationUnit:"d" as const,limit:3,frequencyDefaults:{byFrequency:{"freq:2/d":["08:00","20:00"]}}};
const provider: ParseOptions = {instructionActionMap:{settlex:{code:"settlex",display:"Settle",procedural:true,
  semanticClass:"position",argumentParser:"duration-activity",realizer:"duration-activity"}}};
function views(text:string,options?:ParseOptions) {
  const p=parseSig(text,options);
  return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);
}

it.each([
  ["Lie flat after taking","lie-down","taking",undefined],
  ["นอนราบหลังรับประทานยา","lie-down","รับประทานยา",undefined],
  ["settlex after taking","settlex","taking",provider]
] as const)("keeps the selected %s procedure with the standing tablet and a separately authored noon capsule", (text,lemma,activity,config)=>{
  for(const w of views("1 tab PO BID x7d; "+text+"; Take 2 capsules at noon",config)) {
    const [standing,other]=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
    const action=standing.syntax?.instructionGraph?.actions?.find(f=>f.predicate.lemma===lemma);
    expect(action?.polarity).toBeUndefined();
    expect(action?.args).toEqual([expect.objectContaining({role:"activity",relation:"after",text:activity})]);
    expect(other.syntax?.instructionGraph?.actions?.some(f=>f.predicate.lemma===lemma)).not.toBe(true);
    expect(nextDueDosesDetailed(w,query).map(e=>[e.time.slice(11,16),e.administration.amounts?.[0]?.quantity?.value,
      e.administration.amounts?.[0]?.quantity?.unit])).toEqual([["08:00",1,"tab"],["12:00",2,"cap"],["20:00",1,"tab"]]);
    expect(()=>calculateTotalUnits({...query,dosage:w})).toThrowError(expect.objectContaining({code:"incompatible-dose-units"}));
  }
});
it("retains the two explicitly written medication choices and the independently scheduled standing dose",()=>{
  for(const w of views("1 tab PO BID x7d; Lie flat after taking; Take 2 capsules at noon or Take 2 tablets at 22:00")) {
    const [prior,left,right]=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
    expect(prior.choice).toBeUndefined();
    expect(()=>calculateTotalUnits({...query,dosage:w})).toThrowError(expect.objectContaining({code:"alternative-choice-required"}));
    for(const [opt,time] of [[left,"12:00"],[right,"22:00"]] as const) {
      const pick={...query,alternativeChoices:{[opt.choice!.groupId]:opt.choice!.branchId}};
      const clocks=nextDueDosesDetailed(w,pick).map(e=>e.time.slice(11,16));
      expect(clocks.sort()).toEqual(["08:00","20:00",time].sort());
      const all = nextDueDosesDetailed(w,{...pick,limit:24}).map(e=>e.time.slice(11,16));
      expect(new Set(all)).toEqual(new Set(["08:00","20:00",time]));
      if(opt===right)expect(calculateTotalUnits({...pick,dosage:w}).totalUnits).toBe(28);
      else expect(()=>calculateTotalUnits({...pick,dosage:w})).toThrowError(expect.objectContaining({code:"incompatible-dose-units"}));
    }
  }
});
it("does not promote the unsupported custom head, a signed warning or an unmeasured procedure into medication",()=>{
  for(const w of views("settlex after taking")) {
    const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations.flatMap(x=>x.syntax?.instructionGraph?.actions??[]));
    expect(a.some(x=>x.predicate.lemma==="settlex")).toBe(false);
    expect(nextDueDosesDetailed(w,query).some(e=>e.administration.amounts?.length)).toBe(false);
  }
  for(const w of views("1 tab PO BID x7d; ไม่ควรจะนอนราบหลังรับประทานยา")) {
    const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
    const f=m.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(x=>x.predicate.lemma==="lie-down");
    expect([f?.polarity,f?.modality]).toEqual(["negate","should"]);
    expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(14);
  }
});
