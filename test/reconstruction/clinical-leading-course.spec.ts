import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,calculateTotalUnits,nextDueDoses,toFhirR5Dosages} from "../../src";
const q={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",limit:64,durationValue:7,durationUnit:"d" as const};
function wires(s:string,locale?:"en"|"th"){const p=parseSig(s,{locale});expect(p.meta.leftoverText,s).toBeFalsy();return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(d=>JSON.parse(JSON.stringify(d)));}
function all(s:string,fn:(w:any)=>void){for(const w of wires(s)){fn(w);for(const locale of ["en","th"] as const)for(const c of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))fn(c);}}
it("keeps the first day on the original eye phase; switches from hourly to q4h without doubling either",()=>all("Put 1 drop right eye every hour for first day then every 4 hours",w=>{
 const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 for(const a of rows){expect(a.amounts[0].quantity.value).toBe(1);expect(a.target?.coding?.[0].display).toMatch(/right/i);}
 expect(rows.map(a=>a.schedule?.recurrence?.period)).toEqual([1,4]);expect(rows[0].schedule?.recurrence?.courseLength?.value).toBe(1);
 expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(60);
 const visits=nextDueDoses(w,q);expect(visits[23].slice(0,16)).toBe("2027-01-04T23:00");expect(visits[24].slice(0,16)).toBe("2027-01-05T00:00");expect(visits[25].slice(0,16)).toBe("2027-01-05T04:00");
}));
it.each([["Take 1 tablet twice daily for the first three days then once daily for 2 days",8],
 ["For the initial 2 days take 1 tablet daily",2],["Take 1 tablet daily for first 2–3 days",3]] as const)("keeps the selected initial magnitude: %s",(s,total)=>all(s,w=>expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(total)));
it.each(["the first day after surgery","the first week of each month","the first two days after surgery","the first day or two","first days","the second week"])("does not turn a noninitial or open period into a complete order-relative course: %s",p=>{
 const w=parseSig("Take 1 tablet daily for "+p).fhirNext;expect(nextDueDoses(w,q)).toEqual([]);
});
it("ordinary Thai 'put' with no medication amount remains nondosing",()=>{const w=parseSig("ใส่ถุงมือ",{locale:"th"}).fhirNext;
 expect(importCanonicalCourse(w).stages.flatMap(x=>x.administrations).flatMap(x=>x.amounts??[])).toEqual([]);expect(nextDueDoses(w,q)).toEqual([]);
});
it("retains the governed original sleep event throughout the 14-night bilateral course",()=>all("Use 1 drop OU before sleeping for 14 nights",w=>{
 const visits=nextDueDoses(w,{...q,limit:18});expect(visits).toHaveLength(14);
 expect(visits[0].slice(0,16)).toBe("2027-01-04T22:00");expect(visits[13].slice(0,16)).toBe("2027-01-17T22:00");
 expect(calculateTotalUnits({...q,durationValue:21,dosage:w}).totalUnits).toBe(28);
}));
it.each(["sleeping","with sleeping"])("does not turn an ungoverned sleep noun into a time: %s",p=>{
 expect(nextDueDoses(parseSig("Use 1 drop OU "+p).fhirNext,q)).toEqual([]);
});
