import {it,expect} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDosesDetailed,parseSig,toFhirR5Dosages} from "../../src";
const date="2027-01-04T00:00:00Z",env={from:date,orderedAt:date,timeZone:"UTC",limit:2,durationValue:2,durationUnit:"d" as const};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));
function checkEvery(s:string,cb:(w:any)=>void){
 for(const w of wires(parseSig(s))){cb(w);for(const locale of ["en","th"] as const)for(const c of wires(parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale})))cb(c);}
}
it.each([
 ["1 tablet as needed for pain. Take 2 tablets at noon.",2,"12:00"],
 ["Take 2 tablets at noon and 1 tablet as needed for pain.",2,"12:00"],
 ["Take 1 tablet daily and 1 tablet as needed for pain.",1,"09:00"],
 ["1 เม็ด เมื่อจำเป็น. กิน 2 เม็ดตอนเที่ยง",2,"12:00"]
] as const)("a true pharmaceutical form with its own explicit Need: %s",(s,qty,at)=>checkEvery(s,w=>{
 const all=importCanonicalCourse(w).stages.flatMap(st=>st.administrations),prn=all.filter(a=>a.asNeeded);
 expect(prn).toHaveLength(1);expect(prn[0].amounts?.[0]?.quantity?.value).toBe(1);
 const due=nextDueDosesDetailed(w,env);
 expect(due.map(v=>[v.time.slice(11,16),v.administration.amounts?.[0]?.quantity?.value])).toEqual([[at,qty],[at,qty]]);
 expect(()=>calculateTotalUnits({...env,dosage:w})).toThrow();
}));
it.each(["1 bottle as needed for pain","1 hour PRN","2 mL water as needed","3 as needed","1 tablet for pain","1 tablet"])("no attested pharmaceutical form and Need pair: %s",s=>checkEvery(s,w=>{
 expect(nextDueDosesDetailed(w,env)).toEqual([]);expect(importCanonicalCourse(w).stages.flatMap(st=>st.administrations).some(a=>a.asNeeded&&a.amounts?.length)).toBe(false);
}));
