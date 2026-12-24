import {expect,it} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,calculateTotalUnits,nextDueDoses} from "../../src";
const o={from:"2027-01-04",orderedAt:"2027-01-04",durationValue:2,durationUnit:"d" as const,timeZone:"UTC",limit:4};
const wires=(s:string,locale="en")=>{const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));};
const error=expect.objectContaining({code:"timing-code-repeat-conflict"});
it.each([["1 tab OD BID","QD",2,"tab",false],["Instill 1 drop OD BID QID","BID",4,"drop",true],["Take 1 tablet QID BID","QID",2,"tab",false]] as const)
("retains both competing original cadences on the same measured recipient: %s",(s,code,freq,unit,eye)=>{
 const check=(w:any)=>{const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(v=>v.amounts?.length);
   expect(a).toHaveLength(1);expect(a[0].amounts![0].quantity).toMatchObject({value:1,unit});
   expect(a[0].schedule?.code?.coding?.[0]?.code).toBe(code);expect(a[0].schedule?.recurrence).toMatchObject({frequency:freq,period:1,periodUnit:"d"});
   if(eye)expect(a[0].target?.coding?.[0]?.code).toBe("1290032005");else expect(a[0].target).toBeUndefined();
   expect(()=>nextDueDoses(w,o)).toThrowError(error);expect(()=>calculateTotalUnits({...o,dosage:w})).toThrowError(error);
 };
 for(const w of wires(s)){check(w);for(const locale of ["en","th"]){const t=formatSig(w,"long",{locale,realizationMode:"normalized"});
   expect(t).toContain(locale==="en"?"Timing requires review":"ต้องตรวจสอบช่วงเวลา");for(const c of wires(t,locale))check(c);}}
});
it("does not mistake a complete anatomical reading, an independent prescription, or a foreign review note for a second cadence",()=>{
 for(const w of wires("Instill 1 drop OD BID")){const m=importCanonicalCourse(w).stages[0].administrations[0];
  expect(m.target?.coding?.[0].code).toBe("1290032005");expect(calculateTotalUnits({...o,dosage:w}).totalUnits).toBe(4);}
 for(const w of wires("Take 1 tablet BID. Take 2 tablets QID."))expect(calculateTotalUnits({...o,dosage:w}).totalUnits).toBe(20);
 for(const w of wires("1 tab (Timing requires review: BID)"))expect(nextDueDoses(w,o)).toEqual([]);
});
it("a changed structured repeat wins over a stale short display on both detached wires, without treating arbitrary text as a dosage",()=>{
 const p=parseSig("1 tab OD BID");
 for(const native of [false,true]){const w=JSON.parse(JSON.stringify(native?p.fhirNext:p.fhir)),d=native?w.step[0].component[0]:w[0];d.timing.repeat.frequency=3;
  for(const locale of ["en","th"]){const t=formatSig(w,"long",{locale,realizationMode:"normalized"});expect(t).toContain("OD TID");expect(t).not.toContain("OD BID");
   for(const v of wires(t,locale)){const a=importCanonicalCourse(v).stages[0].administrations[0];
    expect(a.schedule?.recurrence?.frequency).toBe(3);expect(()=>nextDueDoses(v,o)).toThrowError(error);}}
  d.timing.code.text="Supervised at clinic";expect(formatSig(w,"long",{locale:"en",realizationMode:"normalized"})).toContain("Supervised at clinic");
 }
});
