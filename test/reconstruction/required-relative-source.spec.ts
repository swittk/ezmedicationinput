import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src";
import {recognize} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
const now="2027-01-04T00:00:00Z",query={orderedAt:now,from:now,timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:8};
const time=(h:number)=>Date.parse(now)+h*3600000;
function wires(s:string,locale?:"en"|"th"){const r=parseSig(s,{locale});return [r.meta.canonical.course!,r.fhir,r.fhirNext,toFhirR5Dosages(r.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));}
function all(s:string,check:(wire:ReturnType<typeof wires>[number])=>void){
 for(const w of wires(s)){check(w);for(const locale of ["en","th"] as const){
   for(const z of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))check(z);}}
}
function final(w:ReturnType<typeof wires>[number],amount:number,delay:number){
 const a=importCanonicalCourse(w).stages.flatMap(g=>g.administrations);
 expect(a.map(m=>m.amounts?.[0].quantity?.value)).toEqual([1,amount]);
 expect(nextDueDoses(w,query).map(Date.parse)).toEqual([time(0),time(delay)]);
 expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(1+amount);
}
it.each(["1 tablet now then repeat 2 tablets after 6 hours","Take 1 tablet immediately, repeat 2 tablets after 6 hours",
 "กิน 1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดหลัง 6 ชั่วโมง"])("binds a required, independently measured follow-up to the original single order point: %s",s=>all(s,w=>final(w,2,6)));
it.each(["Take 1 tablet now if pain then repeat 2 tablets after 6 hours",
 "Take 1 tablet now then repeat 2 tablets after 6 hours maximum 3 doses per day",
 "Take 1 tablet at bedtime then repeat 2 tablets after 6 hours","Take 1 tablet now then repeat 2 tablets after 1 day"])(
 "retains the first real regimen without authorizing a second at six hours: %s",s=>all(s,w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(g=>g.administrations);
  expect(rows.some(m=>m.amounts?.[0].quantity?.value===1)).toBe(true);
  expect(rows.some(m=>m.amounts?.[0].quantity?.value===2)).toBe(false);
  expect(nextDueDoses(w,query).map(Date.parse)).not.toContain(time(6));
  expect(()=>calculateTotalUnits({...query,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));
 }));
it("an earlier source point and an ordinary parallel medication cannot grant each other's quantity or clock",()=>{
 const s="Take 1 tablet now. Take 3 capsules at noon then repeat 2 capsules after 6 hours.";
 all(s,w=>{const a=importCanonicalCourse(w).stages.flatMap(g=>g.administrations);
  expect(a.map(m=>m.amounts?.[0]?.quantity?.value)).toEqual([1,3]);expect(nextDueDoses(w,{...query,limit:3}).map(Date.parse)).toEqual([time(0),time(12),time(36)]);});
});
it("editing the structured point or its own dose overrides only that field, without stale source or a second offset in either fresh language",()=>{
 const p=parseSig("1 tablet now then repeat 2 tablets after 6 hours");
 for(const wire of [p.fhir,p.fhirNext])for(const [hour,amount] of [[8,2],[6,4],[8,4]]){
  const w=JSON.parse(JSON.stringify(wire));
  function edit(v:any){if(v===null||typeof v!=="object")return;if(v.url?.endsWith("medication-administration-offset"))v.valueQuantity.value=hour*60;
    if(v.doseQuantity?.value===2)v.doseQuantity.value=amount;for(const x of Object.values(v))edit(x);}
  edit(w);final(w,amount,hour);
  for(const locale of ["en","th"] as const)for(const q of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))final(q,amount,hour);
 }
});
it("compares positive, composite, OR and qualified point ancestry, charging actual singleton sources once on a growing tape",()=>{
 for(const earlier of ["Take 1 tablet now or take 3 tablets at bedtime","Take 1 tablet now daily","Do not take 1 tablet now","Take 1 tablet now when painful"]){
  const s=earlier+" then repeat 2 tablets after 6 hours",tokens=tokenize(s,{}),z=recognize({state:new ParserState(s,tokens),tokens,dateSpans:[],limit:tokens.length});
  expect(z.best(completedUtterance)?.value.links.some(l=>l.repeatedAdministration)).toBeFalsy();}
 let previous=0;for(const n of [1,2,4,8,16]){
  const t=Array(n).fill("1 tablet now then repeat 2 tablets after 6 hours").join("; "),tokens=tokenize(t,{}),r=recognize.withSourceCertificate({state:new ParserState(t,tokens),tokens,dateSpans:[],limit:tokens.length});
  expect(r.best(completedUtterance)?.value.members.length).toBe(n*2);expect(r.sourceCertificate!.supported).toBe(true);if(previous)expect(r.metrics.binaryAttempts).toBeLessThanOrEqual(2.5*previous);previous=r.metrics.binaryAttempts;
 }
});
