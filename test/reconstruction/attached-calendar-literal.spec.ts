import {expect,it} from "vitest";
import {parseSig,importCanonicalCourse,formatSig,calculateTotalUnits,nextDueDoses,toFhirR5Dosages} from "../../src";
const q={from:"2026-10-23T00:00:00Z",orderedAt:"2026-10-23T00:00:00Z",timeZone:"UTC",limit:4,durationValue:4,durationUnit:"d" as const};
function wires(s:string,locale?:"en"|"th"){const p=parseSig(s,{locale});expect(p.meta.leftoverText,s).toBeFalsy();return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));}
it.each([["ถึงวันที่25/10/2569","end",3],["ตั้งแต่วันที่25/10/2569","start",2]] as const)("joins an original Thai date before fraction normalization: %s",(s,bound,n)=>{
 const test=(w:any)=>{const a=importCanonicalCourse(w).stages[0].administrations[0];expect(a.amounts[0].quantity).toMatchObject({value:1,unit:"tab"});expect(a.schedule?.recurrence).toMatchObject({frequency:1,period:1,periodUnit:"d",calendarWindow:{[bound]:"2026-10-25"}});
 expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:n,unit:"tab"});
 expect(nextDueDoses(w,q).slice(0,n).map(v=>v.slice(0,10))).toEqual(bound==="end"?["2026-10-23","2026-10-24","2026-10-25"]:["2026-10-25","2026-10-26"]);};
 for(const w of wires("รับประทาน 1 เม็ด ทุกวัน "+s)){test(w);for(const locale of ["en","th"] as const)for(const b of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))test(b);}
});
it("keeps a genuine nearby half-tablet distinct; an impossible civil point cannot become an end date",()=>{
 const a=importCanonicalCourse(parseSig("กิน 1/2 เม็ด ทุกวัน ถึงวันที่25/10/2569",{locale:"th"}).fhir).stages[0].administrations[0];
 expect(a.amounts[0].quantity).toMatchObject({value:0.5,unit:"tab"});expect(a.schedule?.recurrence?.calendarWindow?.end).toBe("2026-10-25");
 const bad=parseSig("รับประทาน 1 เม็ด ทุกวัน ถึงวันที่31/02/2569",{locale:"th"});expect(nextDueDoses(bad.fhir,q)).toEqual([]);
});