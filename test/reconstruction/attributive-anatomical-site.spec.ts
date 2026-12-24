import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits} from "../../src";
import type {ParseOptions} from "../../src/types";
const query={from:"2027-01-04",orderedAt:"2027-01-04",timeZone:"UTC",durationValue:7,durationUnit:"d" as const};
function wires(text:string,options?:ParseOptions){const p=parseSig(text,options);return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));}
const rows=(w:ReturnType<typeof wires>[number])=>importCanonicalCourse(w).stages.flatMap(x=>x.administrations);
it.each([
 ["Apply 1 patch to intact skin every 72 hours","intact skin","ผิวหนังไม่เป็นแผล",3],
 ["Apply 1 g to intact skin only at noon","intact skin only","ผิวหนังไม่เป็นแผลเท่านั้น",7],
 ["Apply 1 g to the clean skin at noon","clean skin","ผิวหนังสะอาด",7],
 ["Apply 1 g to hairless skin at noon","hairless skin","ผิวหนังไม่มีขน",7],
 ["ทา 1 g บริเวณทั่วทั้งผิวหนัง ตอนเที่ยง","skin","ทั่วทั้งผิวหนัง",7],
] as const)("qualifies only the actual selected anatomical head: %s",(src,en,th,total)=>{
 const actual=wires(src),labels=new Set<string>();
 for(const w of actual)for(const [locale,wording] of [["en",en],["th",th]] as const){
  const s=formatSig(w,"long",{locale,realizationMode:"normalized"});expect(s).toContain(wording);labels.add(s);
 }
 for(const w of [...actual,...Array.from(labels).flatMap(s=>wires(s))]){
  const a=rows(w).find(r=>r.amounts?.length);expect(a?.target?.coding?.[0].code).toBe("181469002");
  expect(a?.target?.text).toContain(en);expect(a?.amounts?.[0].quantity?.value).toBe(1);
  expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(total);
 }
});
it("retains a caller's entire coded target rather than replacing it with the bare head's code",()=>{
 const options:ParseOptions={siteCodeMap:{"intact skin":{text:"clinical intact skin",coding:{system:"urn:test",code:"qualified-skin"}}}};
 for(const w of wires("Apply 1 patch to intact skin every 72 hours",options))
  expect(rows(w).find(r=>r.amounts?.length)?.target?.coding?.[0].code).toBe("qualified-skin");
});
it("does not turn a qualified prohibition or a separate cleaning action into an administration",()=>{
 for(const w of wires("Do not apply 1 patch to intact skin.")){
  expect(rows(w).filter(r=>r.amounts?.length)).toEqual([]);
  expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(0);
 }
 for(const w of wires("Clean skin. Take 1 tablet at noon.")){
  const m=rows(w).find(r=>r.amounts?.length);expect(m?.amounts?.[0].quantity?.unit).toBe("tab");expect(m?.target).toBeUndefined();
  expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(7);
 }
});

it("cannot reinterpret a transitive verb with its own article as an inherent qualifier on bare skin",()=>{
 for(const w of wires("Apply 1 g to clean the skin BID"))
  expect(rows(w).some(a=>a.amounts?.length&&a.target?.text==="clean skin")).toBe(false);
});
