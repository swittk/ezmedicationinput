import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,calculateTotalUnits,nextDueDoses,toFhirR5Dosages} from "../../src";
const q={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",limit:64,durationValue:7,durationUnit:"d" as const};
function wires(s:string,locale?:"en"|"th"){
 const p=parseSig(s,{locale});expect(p.meta.leftoverText,s).toBeFalsy();
 return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));
}
function check(s:string,fn:(w:any)=>void){for(const w of wires(s)){
 fn(w);for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const cold of wires(label,locale))fn(cold);}}}
it("keeps a truly single weighted treatment on the original immediate point",()=>check("Give 2 mg/kg IV once now",w=>{
 const a=importCanonicalCourse(w).stages[0].administrations[0];expect(a.amounts[0].quantity).toMatchObject({value:2,unit:"mg/kg"});
 expect(a.schedule?.recurrence).toMatchObject({anchors:["IMD"],count:1});expect(nextDueDoses(w,q).map(t=>t.slice(0,16))).toEqual(["2027-01-04T00:00"]);
}));
it("keeps a single infusion and its true occurrence duration, not four separate hourly doses",()=>check("Give 1 L over 4 hours once",w=>{
 const a=importCanonicalCourse(w).stages[0].administrations[0];expect(a.schedule?.recurrence).toMatchObject({count:1,occurrenceDuration:4,occurrenceDurationUnit:"h"});
 expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:1,unit:"L"});expect(nextDueDoses(w,q)).toHaveLength(1);
}));
it.each([["once every other morning",4],["once at noon every 3 days",3],["once every other morning for 3 doses",3],["every other morning once only",1],["once daily",7],["once every 8 hours",21],["at noon once",1]] as const)("standing vs periodic once: %s",(tail,total)=>check("Take 1 tablet "+tail,w=>{
 expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:total,unit:"tab"});
}));
it("preserves the actual selected Now for a subsequent mandatory measured repeat",()=>check("Take 1 tablet once now then repeat 2 tablets after 6 hours",w=>{
 expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:3,unit:"tab"});
 expect(nextDueDoses(w,q).map(t=>t.slice(0,16))).toEqual(["2027-01-04T00:00","2027-01-04T06:00"]);
}));
