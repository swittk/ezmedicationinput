import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,calculateTotalUnits,nextDueDosesDetailed,toFhirR5Dosages} from "../../src";
const q={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",limit:2,durationValue:2,durationUnit:"d" as const};
function wires(s:string,locale:"en"|"th"="en"){const x=parseSig(s,{locale});return [x.meta.canonical.course!,x.fhir,x.fhirNext,toFhirR5Dosages(x.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));}
function fresh(s:string,check:(wire:any)=>void){for(const w of wires(s)){check(w);for(const locale of ["en","th"] as const)for(const z of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))check(z);}}
it.each([
 ["Take 1 tablet daily 15 minutes before exercise.","before","256235009",{offset:15}],
 ["Take 1 tablet daily at least 15 minutes before dialysis.","before","108241001",{offsetMin:15}],
 ["Take 1 tablet daily after bathing 15–30 minutes.","after","129002005",{offsetMin:15,offsetMax:30}],
 ["Take 1 tablet daily within 30 minutes after showering.","after","showering",{offsetMax:30}]
] as const)("keeps a physical placement relative to its real undated Activity: %s",(s,relation,code,offset)=>fresh(s,w=>{
 const a=importCanonicalCourse(w).stages[0].administrations[0];
 expect(a.amounts?.[0]?.quantity?.value).toBe(1);
 expect(a.schedule?.recurrence?.activityTiming).toMatchObject([{activity:{coding:{code}},relation,...offset}]);
 expect(nextDueDosesDetailed(w,q)).toEqual([]);
 expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:2,quantityKind:"maximum"});
}));
it.each(["Do not drive 30 minutes after dialysis. Take 2 tablets at noon.","Take 2 tablets at noon. Do not drive 30 minutes after dialysis."])("keeps a signed offset with the nondosing instruction: %s",s=>fresh(s,w=>{
 const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),warning=a.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).find(f=>f.predicate.lemma==="drive")!;
 expect(warning.polarity).toBe("negate");expect(warning.args).toEqual(expect.arrayContaining([expect.objectContaining({role:"duration",activityOffset:true,quantity:expect.objectContaining({value:30})}),expect.objectContaining({role:"activity",relation:"after"})]));
 expect(nextDueDosesDetailed(w,q).map(v=>[v.time.slice(11,16),v.administration.amounts?.[0]?.quantity?.value])).toEqual([["12:00",2],["12:00",2]]);
}));
it("the emitted Activity displacement follows a detached edit, not its original duration wording",()=>{
 const x=parseSig("Take 1 tablet daily 30 minutes after dialysis.");
 for(const original of [x.fhir,x.fhirNext]){
  const z=JSON.parse(JSON.stringify(original));let changed=0;
  function edit(v:any){if(!v||typeof v!=="object")return;if(v.url==="offset"&&v.valueQuantity?.value===30){v.valueQuantity.value=45;changed++;}Object.values(v).forEach(edit);}
  edit(z);expect(changed).toBe(1);
  for(const locale of ["en","th"] as const){const l=formatSig(z,"long",{locale,realizationMode:"normalized"});expect(l).not.toContain("30");
   for(const w of wires(l,locale))expect(importCanonicalCourse(w).stages[0].administrations[0].schedule?.recurrence?.activityTiming).toMatchObject([{relation:"after",offset:45,activity:{coding:{code:"108241001"}}}]);}
 }
});
it("during is not a direction and an incomplete or doubled displacement cannot acquire an event anchor",()=>{
 for(const s of ["Take 1 tablet 30 minutes during exercise","Take 1 tablet 30 minutes before surgery 2 hours","Take 1 tablet 30 minutes before"]){
  for(const w of wires(s))expect(importCanonicalCourse(w).stages.flatMap(st=>st.administrations).every(a=>!a.schedule?.recurrence?.activityTiming)).toBe(true);
 }
});
