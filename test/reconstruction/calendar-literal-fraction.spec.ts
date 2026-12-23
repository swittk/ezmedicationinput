import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages} from "../../src";
import type {ParseOptions} from "../../src";
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));
it.each([["en-GB","28/9","2026-09-28"],["en-US","9/28","2026-09-28"],["en-GB","5/6","2026-06-05"],["en-US","5/6","2026-05-06"]])("retains the original compact civil literal under its registered governor and the actual independent fractional dose: %s %s",(locale,literal,iso)=>{
 const opts:ParseOptions={locale,datePolicy:{referenceDate:"2026-07-01",dateOrder:locale==="en-US"?"MDY":"DMY"}};
 const p=parseSig("Take 1/2 tablet daily from "+literal,opts);
 function check(w:any){const a=importCanonicalCourse(w).stages.flatMap(st=>st.administrations).filter(x=>x.amounts?.length);
 expect(a).toHaveLength(1);expect(a[0].amounts![0].quantity.value).toBe(.5);
 expect(a[0].schedule?.recurrence?.calendarWindow?.start).toBe(iso);expect(a[0].schedule?.recurrence?.frequency).toBe(1);}
 for(const w of wires(p)){check(w);for(const lang of ["en","th"]){const label=formatSig(w,"long",{locale:lang,realizationMode:"normalized"});const q=parseSig(label,{locale:lang,datePolicy:{referenceDate:"2026-07-01"}});for(const v of wires(q))check(v);}}
});
it("a free fraction is not an appointment and a date alone is not medication",()=>{
 for(const w of wires(parseSig("Take 1/2 tablet at noon."))){const a=importCanonicalCourse(w).stages[0].administrations[0];expect(a.amounts![0].quantity.value).toBe(.5); expect(a.schedule?.recurrence?.calendarWindow).toBeUndefined();}
 for(const w of wires(parseSig("from 28/9",{locale:"en-GB",datePolicy:{referenceDate:"2026-09-27"}})))expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).some(a=>a.amounts?.length)).toBe(false);
});
