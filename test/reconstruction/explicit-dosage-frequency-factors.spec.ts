import {it,expect} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,nextDueDoses,importCanonicalCourse,calculateTotalUnits} from "../../src";
const at="2027-01-04T00:00:00Z",q={from:at,orderedAt:at,timeZone:"UTC",limit:2,durationUnit:"d" as const,durationValue:2,
 frequencyDefaults:{byCode:{TID:["07:11","13:11","19:11"]},byFrequency:{"freq:3/d":["09:13","14:13","21:13"]}}};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));
it.each([["1.5 x3",1.5,3,9],["1/2 × 3",0.5,3,3],["1x2 po ac",1,2,4],["0.5 x2 po pc x5d",0.5,2,2],["1 * 3",1,3,6]])(
 "keeps each stated factor, with no invented unit or shorthand: %s",(s,a,n,total)=>{
 function check(w:ReturnType<typeof wires>[number]){
  const [rx]=importCanonicalCourse(w).stages.flatMap(st=>st.administrations);
  expect(rx.amounts?.map(t=>[t.quantity.value,t.quantity.unit])).toEqual([[a,undefined]]);
  expect(rx.method).toBeUndefined();
  expect(rx.schedule?.recurrence).toMatchObject({frequency:n,period:1,periodUnit:"d"});expect(rx.schedule?.code?.coding?.[0]?.code).toBeUndefined();
  expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(total);
  if(n===3)expect(nextDueDoses(w,q)[0]).toBe("2027-01-04T09:13:00+00:00");
 }
 for(const w of wires(parseSig(String(s)))){check(w);for(const locale of ["en","th"]){const rendered=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const cold of wires(parseSig(rendered,{locale})))check(cold);}}
});
it.each(["1x0","0x3","1x3 OD","Run 2x3","Take 1 subcutaneously twice daily","Apply a thin layer twice daily"])("does not manufacture a measured scalar prescription: %s",s=>{
 for(const w of wires(parseSig(s)))expect(importCanonicalCourse(w).stages.flatMap(st=>st.administrations).flatMap(a=>a.amounts??[])).toEqual([]);
});
it.each(["2x3 cm", "2 x 3 cm for 5 days","2 × 3 mL on Monday","2 x3 tablets at noon"])("does not turn physical factors into a medication count at any clock: %s",s=>{
 const check=(w:ReturnType<typeof wires>[number])=>expect(nextDueDoses(w,q)).toEqual([]);
 for(const w of wires(parseSig(s))){check(w);for(const locale of ["en","th"])for(const cold of wires(parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale})))check(cold);}
});
it.each(["2x3 cm. Take 1 tablet at noon.","Take 1 tablet at noon. 2x3 cm."])("keeps a genuinely independent noon administration beside physical dimensions: %s",s=>{
 const check=(w:ReturnType<typeof wires>[number])=>{
 expect(nextDueDoses(w,q)).toEqual(["2027-01-04T12:00:00+00:00","2027-01-05T12:00:00+00:00"]);
 expect(importCanonicalCourse(w).stages.flatMap(st=>st.administrations).flatMap(a=>a.amounts??[]).map(a=>a.quantity.value)).toEqual([1]);};
 for(const w of wires(parseSig(s))){check(w);for(const locale of ["en","th"])for(const cold of wires(parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale})))check(cold);}
});
