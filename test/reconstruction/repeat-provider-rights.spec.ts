import {expect,it} from "vitest";
import {AdviceArgumentRole,parseSig,formatSig,importCanonicalCourse,calculateTotalUnits,nextDueDoses,toFhirR5Dosages,type ParseOptions} from "../../src";
const zero="2027-01-04T00:00:00+00:00",q={from:zero,orderedAt:zero,timeZone:"UTC",limit:6,durationValue:4,durationUnit:"d" as const};
function law(acceptsAmount:boolean,definesDose:boolean):ParseOptions{return {instructionActionMap:{retake:{code:"retry",display:"Retake",i18n:{en:"Retake",th:"รีเทค"},aliases:["retake","รีเทค"],semanticClass:"repeat",procedural:true,realizer:"relation-duration",acceptsAmount,definesDose}}};}
function check(s:string,options:ParseOptions,inspect:(w:any)=>void){
 const raw=(text:string,locale?:"en"|"th")=>{const p=parseSig(text,{...options,locale});expect(p.meta.leftoverText,text).toBeFalsy();return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>structuredClone(x));};
 for(const w of raw(s)){inspect(w);for(const locale of ["en","th"]as const){const text=formatSig(w,"long",{...options,locale,realizationMode:"normalized"});for(const v of raw(text,locale))inspect(v);}}
}
it.each([[true,true],[true,false],[false,false]] as const)("the registered predicate's Amount and Dose rights travel with its own occurrence: %s / %s",(argument,medication)=>check("Take 1 tablet now, retake 2 tablets daily at bedtime PRN",law(argument,medication),w=>{
 const rows=importCanonicalCourse(w).stages.flatMap(t=>t.administrations),actual=rows.flatMap(r=>r.amounts??[]).map(x=>[x.quantity.value,x.quantity.unit]);
 expect(actual).toEqual(medication?[[1,"tab"],[2,"tab"]]:[[1,"tab"]]);expect(rows[0].asNeeded).toBeFalsy();
 const repeat=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(a=>a.predicate.lemma==="retry");
 expect(repeat?.args.some(a=>a.role===(argument?"amount":"object")&&a.quantity?.value===2)).toBe(true);
 if(!medication){expect(repeat?.args.some(a=>a.role==="time"&&a.coding?.code==="QD")).toBe(true);expect(repeat?.args.some(a=>a.role==="time"&&a.normalized==="HS")).toBe(true);}
 if(medication){expect(rows.find(r=>r.amounts?.[0].quantity.value===2)?.asNeeded).toBe(true);expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:9,quantityKind:"maximum"});}
 else {expect(nextDueDoses(w,q)).toEqual([zero]);if(argument)expect(()=>calculateTotalUnits({...q,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));else expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(1);}
}));
it("honors a real predicate only on its independently licensed measured visit",()=>check("Take 1 tablet now. Retake 2 tablets at 18:00 if pulse is below 60",law(true,true),w=>{
 const yes={...q,evaluateCondition:()=>true},no={...q,evaluateCondition:()=>false};
 expect(nextDueDoses(w,yes).slice(0,2)).toEqual([zero,"2027-01-04T18:00:00+00:00"]);expect(nextDueDoses(w,no)).toEqual([zero]);
 expect(calculateTotalUnits({...yes,dosage:w}).totalUnits).toBe(9);expect(calculateTotalUnits({...no,dosage:w}).totalUnits).toBe(1);
}));
it("an unrelated numeric lab procedure cannot activate even an explicitly dose-capable registered head",()=>check("Take 1 tablet now. Retake 2 blood tests at noon",law(true,true),w=>{
 const rows=importCanonicalCourse(w).stages.flatMap(t=>t.administrations),a=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(a=>a.predicate.lemma==="retry");
 expect(a?.args.some(a=>a.role==="object"&&a.quantity?.value===2&&a.normalized==="blood tests")).toBe(true);expect(nextDueDoses(w,q)).toEqual([zero]);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(1);
}));
it.each([", "," and ",". "])("a measured registered Repeat starts at its first subsequent interval, not alongside its antecedent (%s)",separator=>check("Take 1 tablet now"+separator+"retake 2 tablets every 6 hours up to 3 doses",law(true,true),w=>{
 const rows=importCanonicalCourse(w).stages.flatMap(t=>t.administrations);
 expect(rows.flatMap(r=>r.amounts??[]).map(a=>a.quantity.value)).toEqual([1,2]);
 const retry=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(a=>a.predicate.lemma==="retry");
 expect(retry?.args.some(a=>a.role==="amount"&&a.quantity?.value===2)).toBe(true);
 expect(nextDueDoses(w,q)).toEqual([zero,...["06","12","18"].map(h=>"2027-01-04T"+h+":00:00+00:00")]);
 expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(7);
}));

it("a required measured Retake can use the original Now once, not as an ongoing cadence",()=>check("Take 1 tablet now, retake 2 tablets after 6 hours",law(true,true),w=>{
 expect(nextDueDoses(w,q)).toEqual([zero,"2027-01-04T06:00:00+00:00"]);
 expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(3);
}));
it("an overt alternative never donates its preceding visit to the other branch",()=>check("Take 1 tablet now or retake 2 tablets every 6 hours up to 3 doses",law(true,true),w=>{
 const rows=importCanonicalCourse(w).stages.flatMap(t=>t.administrations);expect(rows).toHaveLength(2);
 expect(()=>calculateTotalUnits({...q,dosage:w})).toThrow();
 for(const r of rows){const ch=r.choice!;expect(ch).toBeTruthy();const selected={...q,alternativeChoices:{[ch.groupId]:ch.branchId}};
   expect(calculateTotalUnits({...selected,dosage:w}).totalUnits).toBe(r.amounts![0].quantity.value===1?1:6);
   expect(nextDueDoses(w,selected)[0]).toBe(zero);}
}));

it("a declared whole procedural Object defeats a coinciding Amount only for its licensed recipient",()=>{
 const cfg={...law(true,true),instructionConceptMap:{"2 tablets":{code:"named-task",display:"named task",role:AdviceArgumentRole.Object,
  aliases:["named task"],localeAliases:{th:["กิจกรรมทดสอบ"]},i18n:{th:"กิจกรรมทดสอบ"}}}};
 check("Take 1 tablet now, retake 2 tablets every 6 hours up to 3 doses",cfg,w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(t=>t.administrations),task=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(a=>a.predicate.lemma==="retry");
  expect(task?.args.some(a=>a.role==="object"&&a.coding?.code==="named-task")).toBe(true);
  expect(nextDueDoses(w,q)).toEqual([zero]);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(1);
 });
});
