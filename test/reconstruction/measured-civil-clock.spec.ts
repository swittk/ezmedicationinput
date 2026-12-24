import {it,expect} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,nextDueDosesDetailed} from "../../src";
const d={orderedAt:"2027-01-03T00:00Z",from:"2027-01-03T00:00Z",timeZone:"UTC",limit:2};
function wires(t:string,locale:"en"|"th"="en"){const p=parseSig(t,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));}
function each(t:string,check:(w:any)=>void){for(const raw of wires(t)){check(raw);for(const locale of ["en","th"] as const)for(const w of wires(formatSig(raw,"long",{locale,realizationMode:"normalized"}),locale))check(w);}}
function due(w:any){return nextDueDosesDetailed(w,d).map(x=>[x.time.slice(0,16),x.administration.amounts?.[0]?.quantity.value]);}
it.each([
 ["Instill 3 drops in left eye 15 minutes after 08:30.",15,"08:30:00",3,["2027-01-03T08:45","2027-01-04T08:45"]],
 ["Take 1 tablet 30 minutes before 00:10 on Monday.",-30,"00:10:00",1,["2027-01-03T23:40","2027-01-10T23:40"]],
 ["Take 2 tablets daily 0.5 hours before 08:30.",-30,"08:30:00",2,["2027-01-03T08:00","2027-01-04T08:00"]]
]as const)("keeps elapsed measure, direction and original civil clock on %s",(text,delay,clock,n,times)=>each(text,w=>{
 const med=importCanonicalCourse(w).stages[0].administrations[0];expect(med.delayMinutes).toBe(delay);expect(med.schedule?.recurrence?.clocks).toEqual([clock]);
 expect(due(w)).toEqual(times.map(t=>[t,n]));
}));
it.each(["Do not take 3 tablets 15 minutes after 08:30.","Rinse mouth 15 minutes after 08:30."])("never lets the signed or procedure clock delay the second drug %s",t=>each(t+" Take 2 tablets at noon.",w=>{
 expect(due(w)).toEqual([["2027-01-03T12:00",2],["2027-01-04T12:00",2]]);
 const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(m.find(a=>a.amounts?.length)?.delayMinutes).toBeUndefined();
 expect(m[0].syntax?.instructionGraph?.actions?.[0].args.some(a=>a.quantity?.value===15&&a.normalized==="08:30:00")).toBe(true);
}));
it("respects an edited current signed offset and does not reuse the former measure",()=>{
 const p=parseSig("Take 1 tablet 15 minutes after 08:30."),r5=JSON.parse(JSON.stringify(p.fhir)),r6=JSON.parse(JSON.stringify(p.fhirNext));
 for(const a of [r5[0],r6.step[0].component[0]])a.modifierExtension.find((x:any)=>x.url.endsWith("medication-administration-offset")).valueQuantity.value=-10;
 for(const v of [r5,r6])for(const l of ["en","th"] as const)for(const w of wires(formatSig(v,"long",{locale:l,realizationMode:"normalized"}),l))expect(due(w)).toEqual([["2027-01-03T08:20",1],["2027-01-04T08:20",1]]);
});
it.each(["15–30 minutes before 08:30","before 08:30","15 minutes with 08:30","15 minutes PC 08:30","15 months before 08:30"])("does not invent a known point from %s",t=>{for(const w of wires("Take 1 tablet "+t))expect(due(w)).toEqual([])});
