import {expect,it} from "vitest";
import {AdviceArgumentRole as R,calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDosesDetailed,parseSig,toFhirR5Dosages,type ParseOptions} from "../../src";
const q={orderedAt:"2027-01-04",from:"2027-01-04",durationValue:2,durationUnit:"d" as const,timeZone:"UTC",limit:6};
const names:ParseOptions["instructionConceptMap"]={
 salve:{role:R.Material,code:"ward-salve",display:"salve",coding:{system:"urn:clinic",code:"p"},measuredProductForm:true},
 paste:{role:R.Material,code:"ward-paste",display:"paste",coding:{system:"urn:clinic",code:"q"},measuredProductForm:true}
};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(v=>structuredClone(v));}
function paths(s:string,f:(w:ReturnType<typeof wires>[number])=>void){
 const seen=new Set<string>();for(const w of wires(parseSig(s,{instructionConceptMap:names}))){
  f(w);for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),key=locale+label;
  if(seen.has(key))continue;seen.add(key);for(const detached of wires(parseSig(label,{locale,instructionConceptMap:names})))f(detached);}
 }
}
const med=(product:string)=>"Apply 1 g of "+product+" at noon";
it.each([
 [med("salve"),med("paste")],["Take 1 tablet at noon as needed for pain","Take 1 tablet at noon"],
 ["Take 1 tablet at noon as needed for pain","Take 1 tablet at noon as needed for itching"],
 ["Take 1 tablet at noon if pain","Take 1 tablet at noon"],["Do not take 1 tablet at noon","Take 1 tablet at noon"],
 ["Give 2 mg/kg IV at noon","Give 2 mg IV at noon"],["Give 500 mL over 2 hours at noon","Give 500 mL over 3 hours at noon"]
])("never identifies two co-timed amounts when %s and %s differ in their original medicine or clinical scope",(a,b)=>{
 const s="One administration schedule: ("+a+"; "+b+") for 3 doses";
 paths(s,w=>{expect(nextDueDosesDetailed(w,q)).toEqual([]);expect(()=>calculateTotalUnits({...q,dosage:w})).toThrow();
  expect(formatSig(w,"long",{locale:"en",realizationMode:"normalized"})).toContain(s);
  expect(importCanonicalCourse(w).stages.flatMap(st=>st.administrations).some(m=>m.schedule?.recurrence?.sharedCount?.sameAdministration)).toBe(false);
 });
});
it.each([[true,"salve","p,p",2],[false,"paste","p,q",3]] as const)("distinguishes one authenticated clinic preparation from a pooled allowance for two medicines: %s",(same,product,codes,total)=>{
 const s=(same?"One administration schedule:":"Shared administration allowance:")+" ("+med("salve")+"; "+med(product)+") for 3 doses";
 paths(s,w=>{const m=importCanonicalCourse(w).stages.flatMap(st=>st.administrations);
  expect(m.flatMap(x=>x.syntax?.instructionGraph?.actions.flatMap(a=>a.args.filter(v=>v.role===R.Material).map(v=>v.coding?.code))??[]).join(",")).toBe(codes);
  expect(m.every(x=>!!x.schedule?.recurrence?.sharedCount?.sameAdministration===same)).toBe(true);
  expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(total);
 });
});
