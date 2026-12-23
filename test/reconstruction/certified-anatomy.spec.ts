import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits} from "../../src";
import type {ParseOptions} from "../../src/types";
const q={orderedAt:"2027-01-04",from:"2027-01-04",timeZone:"UTC",durationValue:7,durationUnit:"d" as const};
function views(s:string,o?:ParseOptions){
 const p=parseSig(s,o);return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)];
}
function rows(w:Parameters<typeof importCanonicalCourse>[0]){return importCanonicalCourse(w).stages.flatMap(s=>s.administrations);}
it.each([
 ["Apply 1 g to each eye","54485002","40638003",1],
 ["Apply to both eyes 1 g","54485002","40638003",1],
 ["Instill 2 drops in the left ear","10547007","89644007",2],
 ["Inject 1 mL in the right arm",undefined,"53120007:272741003=24028007",1],
 ["Inject 2 mL into the vein","47625008","181367001",2],
 ["Inject 2 mL on the right arm",undefined,"53120007:272741003=24028007",2]
] as const)("selects only the actual anatomical recipient on the same head, before or after its measured amount: %s",(s,route,site,n)=>{
 for(const w of views(s)){
  const ra=rows(w).find(a=>a.amounts?.length);
  expect(ra?.amounts?.[0].quantity?.value).toBe(n);expect(ra?.route?.coding?.[0].code).toBe(route);
  expect(ra?.target?.coding?.[0].code).toBe(site);
 }
});
it("retains a caller-defined exact anatomical site, and never transfers it between administrations",()=>{
 const options:ParseOptions={siteCodeMap:{"clinic patch zone":{coding:{system:"urn:clinic",code:"cx"},text:"clinic patch zone",aliases:["safe field"]}}};
 for(const w of views("Apply 1 g to the safe field. Take 2 tablets.",options)){
  const a=rows(w).find(x=>x.amounts?.[0].quantity?.unit==="g"),b=rows(w).find(x=>x.amounts?.[0].quantity?.unit==="tab");
  expect(a?.target?.coding?.[0].code).toBe("cx");expect(b?.amounts?.[0].quantity?.value).toBe(2);expect(b?.target).toBeUndefined();
 }
});
it("preserves true undosed local ocular care across its actual own labels and refuses a contradictory route",()=>{
 const raw=views("Wash both eyes."),labels=new Set(raw.flatMap(w=>["en","th"].map(locale=>formatSig(w,"long",{locale,realizationMode:"normalized"}))));
 for(const w of [...raw,...Array.from(labels).flatMap(s=>views(s))]){
  expect(rows(w).some(a=>a.target?.coding?.[0].code==="40638003")).toBe(true);
  expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(0);
 }
 for(const s of ["Take 1 tablet orally in each eye","Instill 1 drop in each eye orally"])
  for(const w of views(s))expect(rows(w).filter(a=>a.amounts?.length)).toEqual([]);
});
it("qualifies genuine active holder data for every stock and customized anatomical source, deferring actual Site ownership",async()=>{
 const {checkLexicalWork}=await import("../../src/composition/bounded"),{certifiedAnatomyGrammar:g}=await import("../../src/composition/grammar/anatomy/certified");
 for(const f of [g,g.configured!.using({siteCodeMap:{"clinic spot":{system:"urn:clinic",code:"spot",display:"Clinic spot"}}})]){
  const evidence=checkLexicalWork(f);expect(evidence.supported).toBe(true);
  expect(evidence.ports.map(p=>p.id).sort()).toEqual(f.lexicalPorts.map(p=>p.id).sort());
  expect(evidence.ports.every(p=>p.work?.basis==="immutable-trie")).toBe(true);
  expect(evidence.ports.find(p=>p.id==="anatomy.original")?.selected).toBe("deferred");
 }
});
