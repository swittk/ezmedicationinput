import { expect, it } from "vitest";
import { FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../../src";
import { AdviceArgumentRole } from "../../src/types";
const window = { orderedAt:"2027-01-04T00:00:00Z", from:"2027-01-04T00:00:00Z", timeZone:"UTC", limit:2 };
type Opts = Parameters<typeof parseSig>[1];
function wires(text:string,options?:Opts){
  const p=parseSig(text,options);
  return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(wire=>structuredClone(wire));
}
function noAdministration(input:Parameters<typeof importCanonicalCourse>[0]){
  expect(nextDueDosesDetailed(input,window)).toEqual([]);
  let value;
  try {value=calculateTotalUnits({dosage:input,...window,durationValue:7,durationUnit:FhirPeriodUnit.Day});}
  catch(e){expect(e).toMatchObject({code:expect.stringMatching(/^(?:missing-dose|timing-required)$/)});return;}
  expect(value.totalUnits).toBe(0);
}
it.each(["at 08:00","once daily"])("keeps the bound tablet executable %s",suffix=>{
  for(const wire of wires("Take 1 tablet "+suffix)){
    const rows=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations);
    expect(rows.flatMap(r=>r.amounts??[])).toMatchObject([{quantity:{value:1,unit:"tab"}}]);
    expect(calculateTotalUnits({dosage:wire,...window,durationValue:2,durationUnit:FhirPeriodUnit.Day})).toMatchObject({totalUnits:2,unit:"tab"});
    if(suffix==="at 08:00") expect(nextDueDoses(wire,window).map(Date.parse)).toEqual([Date.UTC(2027,0,4,8),Date.UTC(2027,0,5,8)]);
  }
});
it("keeps three coordinated amounts and does not manufacture exclusive choices",()=>{
  for(const wire of wires("Take 1 tablet in the morning and 2 tablets and 3 tablets")){
    const rows=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations);
    expect(rows.flatMap(r=>(r.amounts??[]).map(a=>[a.quantity?.value,a.quantity?.unit]))).toEqual([[1,"tab"],[2,"tab"],[3,"tab"]]);
    expect(rows.find(r=>r.amounts?.some(a=>a.quantity?.value===1))?.schedule?.recurrence?.anchors).toContain("MORN");
    expect(rows.some(r=>r.choice)).toBe(false);
    // Any unresolved member must not silently contribute invented scheduled supply.
    if(rows.some(r=>r.amounts?.length && !r.schedule)) expect(()=>calculateTotalUnits({dosage:wire,...window,durationValue:2,durationUnit:FhirPeriodUnit.Day})).toThrowError(expect.objectContaining({code:"timing-required"}));
  }
});
it.each([
  ["Take 1 tablet now and once daily",false],["Take 1 tablet now or once daily",true],["Take 1 tablet once daily and now",false]
] as const)("distinguishes additive and exclusive immediate/cadence positions: %s",(text,exclusive)=>{
  for(const wire of wires(text)){
    const q={...window,limit:3};
    if(!exclusive){expect(nextDueDoses(wire,q).map(Date.parse)).toEqual([Date.UTC(2027,0,4),Date.UTC(2027,0,4,9),Date.UTC(2027,0,5,9)]); continue;}
    const rows=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations);
    const now=rows.find(r=>r.schedule?.recurrence?.anchors?.some(a=>a==="IMD")),daily=rows.find(r=>r.schedule?.recurrence?.periodUnit==="d"&&r.schedule?.recurrence?.frequency===1);
    expect(now?.choice?.groupId).toBeTruthy();expect(daily?.choice?.groupId).toBe(now?.choice?.groupId);expect(daily?.choice?.branchId).not.toBe(now?.choice?.branchId);
    for(const row of [now!,daily!])expect(row.amounts?.some(a=>a.quantity?.value===1&&a.quantity?.unit==="tab")).toBe(true);
    expect(()=>nextDueDoses(wire,q)).toThrowError(expect.objectContaining({code:"alternative-choice-required"}));
  }
});
it.each([
  ["Wash hands before use. Dry hands.","en","wash","before","dry",null],
  ["Rinse with clean water before use. Do not rinse with water after use.","en","rinse","before","rinse","after"],
  ["ล้างด้วยน้ำสะอาดหลังใช้; ห้ามล้างด้วยน้ำก่อนใช้","th","rinse","after","rinse","before"]
] as const)("preserves each action's local Activity and opposite polarity: %s",(text,locale,first,direction,second,signedDirection)=>{
  for(const wire of wires(text,{locale})){
    const rows=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations), actions=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]);
    expect(actions.some(a=>a.predicate.lemma===first&&!a.polarity&&a.args.some(x=>x.role===AdviceArgumentRole.Activity&&x.relation===direction))).toBe(true);
    expect(actions.some(a=>a.predicate.lemma===second&&(signedDirection ? a.polarity==="negate"&&a.args.some(x=>x.role===AdviceArgumentRole.Activity&&x.relation===signedDirection):!a.polarity))).toBe(true);
    expect(rows.flatMap(r=>r.amounts??[])).toEqual([]);noAdministration(wire);
  }
});
it.each([false,true])("keeps the selected overlapping caller Material and its own phrase (long entry: %s)",long=>{
  const short={role:AdviceArgumentRole.Material,code:"test-short-water",display:"Warm water"};
  const concepts:NonNullable<NonNullable<Opts>["instructionConceptMap"]>={"warm water":short};
  if(long)concepts["warm water then wash hands"]={...short,code:"test-full-material",display:"Clinic preparation"};
  for(const wire of wires("Mix with warm water then wash hands",{instructionConceptMap:concepts})){
    const rows=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations),actions=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]);
    const material=actions.filter(a=>a.predicate.lemma==="mix").flatMap(a=>a.args).find(a=>a.role===AdviceArgumentRole.Material);
    const code=material?.coding?.code??material?.conceptId, wash=actions.some(a=>a.predicate.lemma==="wash");
    expect((code===short.code&&wash)||(long&&code==="test-full-material"&&!wash)).toBe(true);
    expect(rows.flatMap(r=>r.amounts??[])).toEqual([]);noAdministration(wire);
  }
});

const prep = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; rub to form foam; clean external intimate area; then rinse with clean water after use";
const targets = ["wound", "scalp", "arm", "neck", "leg", "hand", "face", "chest"];

function applications(expected: readonly string[]) {
  return expected.map(site => "apply to the " + site).join(" and ") + " after use";
}


it.each([[2,false],[4,false],[8,false],[2,true],[3,true],[8,true]] as const)
("keeps each preparation recipient separate from independent Use (%i Sites, explicit times %s)",(n,timed)=>{
  const expected=targets.slice(0,n);
  const text=prep+" and "+applications(expected)+"; use"+(timed?" in the morning in the evening":"")+". Do not douche the vagina";
  let firstScope:string[]|undefined;
  for (const wire of wires(text,{locale:"en"})){
    const rows=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations);
    const amounts=rows.flatMap(r=>r.amounts??[]);
    expect(amounts).toMatchObject([{range:{low:{value:1,unit:"mL"},high:{value:2,unit:"mL"}}}]);
    const all=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]);
    const positions=["shake","pour","mix","rub","clean","rinse"].map(lemma=>all.findIndex(a=>a.predicate.lemma===lemma));
    expect(positions.every((i,k)=>i>=0&&(k===0||i>positions[k-1]))).toBe(true);
    expect(all.some(a=>a.predicate.lemma==="douche"&&a.polarity==="negate")).toBe(true);
    const seen=rows.filter(r=>r.target?.text&&expected.includes(r.target.text));
    expect(seen.map(r=>r.target!.text)).toEqual(expected);
    for(const r of seen){expect(r.amounts??[]).toEqual([]);expect(r.asNeeded).toBeFalsy();expect(r.choice).toBeUndefined();expect(r.schedule?.recurrence?.anchors??[]).toEqual([]);}
    const scoped=seen.filter(r=>r.schedule?.recurrence?.activityTiming?.some(t=>t.relation==="after"&&t.activity.text==="use")).map(r=>r.target!.text!);
    expect([expected,[expected[expected.length-1]]]).toContainEqual(scoped);
    if(firstScope)expect(scoped).toEqual(firstScope);else firstScope=scoped;
    const due=nextDueDoses(wire,{...window,limit:3,eventClock:{MORN:"08:00",EVE:"20:00"}});
    expect(due.map(Date.parse)).toEqual(timed?[Date.UTC(2027,0,4,8),Date.UTC(2027,0,4,20),Date.UTC(2027,0,5,8)]:[]);
  }
});
