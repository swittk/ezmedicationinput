import {expect,it} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,calculateTotalUnits,nextDueDosesDetailed} from "../../src";
const from="2027-01-04T00:00:00Z",opts={from,orderedAt:from,timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:4,eventClock:{CM:"08:00",CD:"12:30",CV:"18:30"}};
const wire=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(q=>JSON.parse(JSON.stringify(q)));
function check(s:string,f:(v:any)=>void){const p=parseSig(s);expect(p.meta.leftoverText,s).toBeFalsy();for(const v of wire(p)){f(v);for(const locale of ["en","th"] as const){const l=formatSig(v,"long",{locale,realizationMode:"normalized"}),r=parseSig(l,{locale});expect(r.meta.leftoverText,l).toBeFalsy();wire(r).forEach(f);}}}
const rows=(v:any)=>importCanonicalCourse(v).stages.flatMap(s=>s.administrations);
it.each([
 ["Take 1 tablet 20 minutes before lunch and dinner",["12:10","18:10","12:10","18:10"],14],
 ["Take 1 tablet 20 minutes before lunch and 20 minutes after dinner",["12:10","18:50","12:10","18:50"],14],
 ["รับประทาน 1 เม็ด ก่อนอาหารเช้า 30 นาที และเย็น",["07:30","18:00","07:30","18:00"],14],
 ["Take 1 tablet 20 minutes before lunch and dinner for 3 doses",["12:10","18:10","12:10"],3],
 ["Take 1 tablet 20 minutes before lunch. Take 2 tablets with dinner",["12:10","18:30","12:10","18:30"],21],
] as const)("carries a stated displacement only to the governed event nouns, retaining the original total: %s",(s,times,total)=>check(s,v=>{
 expect(calculateTotalUnits({...opts,dosage:v}).totalUnits).toBe(total);
 expect(nextDueDosesDetailed(v,opts).map(d=>d.time.slice(11,16))).toEqual(times);
}));
it.each([["dinner","18:10"],["with dinner","18:30"]] as const)("starts a new unshifted source only at a new governor: %s",(tail,clock)=>check("Take 1 tablet 20 minutes before lunch or "+tail,v=>{
 const branches=rows(v).map(m=>m.choice!); expect(branches).toHaveLength(2);
 for(const [i,c] of branches.entries()){const q={...opts,alternativeChoices:{[c.groupId]:c.branchId}};
 expect(calculateTotalUnits({...q,dosage:v}).totalUnits).toBe(7);expect(nextDueDosesDetailed(v,q).map(d=>d.time.slice(11,16))).toEqual(Array(4).fill(i===0?"12:10":clock));}
}));
it("carries both measured endpoints; a range does not become an exact clock",()=>check("Take 1 tablet 15 to 25 minutes before lunch and dinner",v=>{
 const [m]=rows(v);expect(m.amounts[0].quantity).toMatchObject({value:1,unit:"tab"});
 expect(m.schedule?.recurrence).toMatchObject({anchors:["ACD","ACV"],offsetMin:15,offsetMax:25});
 expect(()=>calculateTotalUnits({...opts,dosage:v})).toThrow();expect(()=>nextDueDosesDetailed(v,opts)).toThrow();
}));
