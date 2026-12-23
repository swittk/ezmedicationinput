import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages,type ParseOptions} from "../../src";
const e={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:2};
const custom:ParseOptions={siteCodeMap:{
 "donor surface":{text:"donor surface",coding:{system:"urn:test",code:"surface"},i18n:{en:"donor surface",th:"แผ่นผิว"}},
 "clinic zone":{text:"clinic zone",coding:{system:"urn:test",code:"zone"},i18n:{en:"clinic zone",th:"เขตผิว"}}
}};
const wires=(s:string,o?:ParseOptions)=>{const p=parseSig(s,o);return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];};
it.each([
 ["Apply 1 g to skin on the left arm where itchy at noon.",undefined,"181469002","53120007:272741003=7771000",true],
 ["ทา 1 กรัม ที่ผิวหนัง บน แขนซ้าย ตอนเที่ยง",undefined,"181469002","53120007:272741003=7771000",false],
 ["Apply 1 g to donor surface on clinic zone at noon.",custom,"surface","zone",false]
] as const)("keeps the independently named Site and prepositional landmark on the original dose across own labels: %s",(s,o,head,target,itch)=>{
 function check(w:ReturnType<typeof wires>[number]){const a=importCanonicalCourse(w).stages.flatMap(t=>t.administrations).find(a=>a.amounts?.[0]?.quantity?.value===1);
  expect(a?.target?.coding?.[0]?.code).toBe(head);expect(a?.siteSpatialRelation?.relationText).toBe("on");expect(a?.siteSpatialRelation?.targetCoding?.code).toBe(target);
  if(itch)expect(a?.syntax?.site?.restrictions?.[0]?.predicate.lemma).toBe("itching");
  expect(calculateTotalUnits({...e,dosage:w}).totalUnits).toBe(2);expect(nextDueDoses(w,e).map(t=>new Date(t).getUTCHours())).toEqual([12,12]);}
 for(const w of wires(s,o)){check(w);for(const locale of ["en","th"]){const text=formatSig(w,"long",{locale,realizationMode:"normalized"});
  if(locale==="en")expect(text).not.toMatch(/[ก-๛]/);for(const v of wires(text,o))check(v);}}
});
it.each(["Apply 1 g to skin on a drug at noon.","Instill 1 drop OD in the left eye at noon."])("neither an unknown Object nor competing cadence falsely locates an independent anatomical site: %s",s=>{
 for(const w of wires(s))for(const t of importCanonicalCourse(w).stages)for(const a of t.administrations)expect(a.siteSpatialRelation).toBeUndefined();
});
