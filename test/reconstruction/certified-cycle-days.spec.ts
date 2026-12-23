import {expect,it} from "vitest";
import {parseSig,nextDueDoses,calculateTotalUnits,formatSig,importCanonicalCourse,toFhirR5Dosages,combineMultilingualDosages} from "../../src";
import {cycleDayConstraintExtension,getCycleDayConstraint} from "../../src/fhir";
const base={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",limit:6,durationValue:100,durationUnit:"d" as const};
const fresh=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
const W=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>fresh(w));
function paths(s:string,check:(w:any)=>void){
 for(const w of W(parseSig(s))){check(w);
 for(const locale of ["en","th"]as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});
  for(const copy of W(parseSig(label,{locale})))check(copy);}}
}
it.each(["Take 1 tablet at noon on cycle day 8 every 28 days starting 10 January 2027 for 3 cycles.",
 "Take 1 tablet at noon on day 8 of every 28-day cycle starting 10 January 2027 for 3 cycles."])("executes one genuinely anchored relative position without materializing dates: %s",s=>{
 paths(s,(w)=>{expect(nextDueDoses(w,base).map(t=>t.slice(0,16))).toEqual(["2027-01-17T12:00","2027-02-14T12:00","2027-03-14T12:00"]);
  expect(calculateTotalUnits({...base,dosage:w}).totalUnits).toBe(3);const a=importCanonicalCourse(w).stages[0].administrations[0];
  expect(a.schedule?.recurrence).toMatchObject({count:3,period:28});expect(a.schedule?.events).toBeUndefined();});
});
const domain={system:"https://www.nlm.nih.gov/mesh",code:"D008597"};
it.each([
 ["Take 1 tablet at noon on days 16 to 25 of the menstrual cycle.",{days:[],dayRanges:[{low:16,high:25}],cycleConcept:domain}],
 ["Take 1 tablet at noon on days 1-5 of the menstrual cycle for 3 cycles.",{days:[],dayRanges:[{low:1,high:5}],cycleConcept:domain,cycles:3,reason:"missing-cycle-length"}],
 ["Take 1 tablet at noon starting on day 2 of the menstrual cycle.",{days:[],startDay:2,cycleConcept:domain}],
 ["Take 1 tablet at noon on days 1-999999 of every 1000000-day cycle starting 10 January 2027 for 999999 cycles.",{days:[],dayRanges:[{low:1,high:999999}],periodDays:1000000,cycles:999999,anchor:"2027-01-10"}],
 ["Take 1 tablet at noon on cycle day 30 every 28 days starting 10 January 2027 for 3 cycles.",{days:[30],periodDays:28,cycles:3,reason:"day-outside-cycle"}],
 ["Take 1 tablet at noon on cycle day 8 every 28 days starting 10 January 2027.",{days:[8],periodDays:28,reason:"unbounded-cycle-count"}],
 ]as const)("preserves the original calendar restriction apart from executable dose/time: %s",(s,fields)=>{
 paths(s,w=>{const m=importCanonicalCourse(w).stages[0].administrations[0];expect(m.amounts[0].quantity).toMatchObject({value:1,unit:"tab"});
 expect(m.cycleDays).toMatchObject(fields);expect(()=>nextDueDoses(w,base)).toThrow(/cycle/i);expect(()=>calculateTotalUnits({...base,dosage:w})).toThrow(/cycle/i);});
});
it("retains a closed-range annotation on its ordinal owner across a reordering and removal",()=>{
 const c={days:[3],dayRanges:[{low:5,high:10},{low:35,high:100}],sourceText:"eligible days",reason:"waiting"};
 const old=cycleDayConstraintExtension(c);for(const child of old.extension!)if(child.url==="dayRange")child.id=String(child.valueRange!.low!.value);
 const moved=cycleDayConstraintExtension({...c,dayRanges:[c.dayRanges[1],{low:11,high:12}]},old);
 expect(moved.extension!.filter(e=>e.url==="dayRange").map(e=>[e.id,e.valueRange?.low?.value])).toEqual([["35",35],[undefined,11]]);
 expect(getCycleDayConstraint({modifierExtension:[moved]})?.dayRanges).toEqual([{low:35,high:100},{low:11,high:12}]);
 expect(moved.extension!.find(e=>e.url.includes("reconciliation")&&e.extension?.[0].id==="5")).toBeDefined();
});
it("matches the same external ordinal set without expanding large ranges",()=>{
 const fields={cycleConcept:domain,sourceText:"",reason:"missing-cycle-length"};
 const one={doseAndRate:[{doseQuantity:{value:1,unit:"tab"}}],modifierExtension:[cycleDayConstraintExtension({...fields,days:[1,2,3]})]};
 const two={doseAndRate:one.doseAndRate,modifierExtension:[cycleDayConstraintExtension({...fields,days:[],dayRanges:[{low:1,high:3}]})]};
 expect(combineMultilingualDosages({en:[one],th:[two]}).ok).toBe(true);
 const crossed={...two,modifierExtension:[cycleDayConstraintExtension({...fields,days:[],dayRanges:[{low:1,high:3000000000}]})]};
 expect(combineMultilingualDosages({en:[one],th:[crossed]}).ok).toBe(false);
});
it.each([false,true])("cannot transfer a cycle restriction to an adjacent independent medication (reverse %s)",reverse=>{
 const a="Take 1 tablet at noon on days 2-4 of the menstrual cycle",b="Take 2 capsules at bedtime";
 paths((reverse?b+". "+a:a+". "+b)+".",w=>{const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 expect(m).toHaveLength(2);const first=m.find(x=>x.amounts[0]?.quantity?.value===1)!,other=m.find(x=>x.amounts[0]?.quantity?.value===2)!;
 expect(first.cycleDays?.dayRanges).toEqual([{low:2,high:4}]);expect(first.schedule?.recurrence?.anchors).toEqual(["NOON"]);
 expect(other.cycleDays).toBeUndefined();expect(other.schedule?.recurrence?.anchors).toEqual(["HS"]);});
});
it("does not duplicate an explicitly reviewed count when re-rendering a normalized named interval",()=>{
 for(const locale of ["en","th"]as const){let doc=parseSig("Take 1 tablet at noon on days 1-5 of the menstrual cycle for 3 cycles.").fhirNext;
  const first=formatSig(doc,"long",{locale,realizationMode:"normalized"});
  for(let i=0;i<3;i++){doc=parseSig(formatSig(fresh(doc),"long",{locale,realizationMode:"normalized"}),{locale}).fhirNext;
   expect(formatSig(fresh(doc),"long",{locale,realizationMode:"normalized"})).toBe(first);}}
});

it.each(["Take 2 tablets orally three times daily. Do not take for more than 5 days per menstrual cycle.",
 "Take 2 tablets orally three times daily for no more than 5 days per menstrual cycle.",
 "รับประทาน 2 เม็ด วันละ 3 ครั้ง หลังอาหาร ไม่เกิน 5 วันต่อรอบเดือน."])("a named cycle ceiling is not a required course duration or visit count: %s",s=>{
 paths(s,w=>{const m=importCanonicalCourse(w).stages.flatMap(x=>x.administrations);expect(m).toHaveLength(1);
  expect(m[0].amounts[0].quantity).toMatchObject({unit:"tab",value:2});expect(m[0].schedule?.recurrence?.frequency).toBe(3);
  expect(m[0].cycleDays).toMatchObject({cycleConcept:domain,maxTreatmentDays:5});expect(m[0].schedule?.duration).toBeUndefined();
  expect(()=>nextDueDoses(w,base)).toThrow(/cycle/i);expect(()=>calculateTotalUnits({...base,dosage:w})).toThrow(/cycle/i);});
});
it.each(["Do not wash for more than 5 days per menstrual cycle.","Do not take 4 tablets for more than 5 days per menstrual cycle.",
 "For more than 5 days per menstrual cycle.","Take 1 tablet for no more than 5 hours per menstrual cycle."])("wrong bearer, comparator or dimension cannot donate treatment days: %s",s=>{
 for(const w of W(parseSig(s))){for(const m of importCanonicalCourse(w).stages.flatMap(k=>k.administrations))expect(m.cycleDays?.maxTreatmentDays).toBeUndefined();}
});
