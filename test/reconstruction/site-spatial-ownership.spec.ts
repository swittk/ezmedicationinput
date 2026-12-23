import {expect,it} from "vitest";
import {calculateTotalUnits,nextDueDoses,formatSig,importCanonicalCourse,parseSig,toFhirR5Dosages} from "../../src/index";
const e={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:2};
const wires=(s:string)=>{const p=parseSig(s);return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];};
const rows=(w:ReturnType<typeof wires>[number])=>importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
it.each([["Apply 1 g below the left knee at noon.","351726001","82169009",false],
 ["Apply 1 g to skin below the left knee at noon.","351726001","82169009",true],
 ["ทา 1 กรัม ผิวหนังใต้เข่าซ้าย ตอนเที่ยง.","351726001","82169009",true]] as const)(
 "keeps an independent landmark distinct from the treatment locus and timed dose over actual fresh wires: %s",(s,rel,tg,based)=>{
 function check(w:ReturnType<typeof wires>[number],l:string){const m=rows(w).find(a=>a.amounts?.some(x=>x.quantity?.value===1));expect(m,l).toBeDefined();
 expect(m?.siteSpatialRelation,l).toMatchObject({relationCoding:{code:rel},targetCoding:{code:tg}});
 if(based)expect(m?.target?.coding?.[0].code,l).toBe("181469002");else expect(m?.target?.coding?.[0].code,l).not.toBe(tg);
 expect(nextDueDoses(w,e).map(d=>new Date(d).getUTCHours()),l).toEqual([12,12]);expect(calculateTotalUnits({...e,dosage:w}).totalUnits,l).toBe(2);}
 for(const w of wires(s)){check(w,s);for(const locale of ["en","th"]){const l=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const v of wires(l))check(v,l);}}
});
it("preserves the purely procedural spatial and relative restrictions without materializing any dose",()=>{
 const s="Wash around the left elbow where itchy.";
 for(const source of wires(s))for(const l of [s,...["en","th"].map(locale=>formatSig(source,"long",{locale,realizationMode:"normalized"}))])for(const w of wires(l)){
  const ms=rows(w),m=ms.find(a=>a.siteSpatialRelation?.targetCoding?.code==="368148009");
  expect(m?.siteSpatialRelation?.relationCoding?.code,l).toBe("355648006");expect(m?.syntax?.site?.restrictions?.[0].predicate.lemma,l).toBe("itching");
  expect(m?.syntax?.instructionGraph?.actions.some(a=>a.predicate.lemma==="wash"),l).toBe(true);expect(ms.flatMap(m=>m.amounts??[]),l).toHaveLength(0);}
});
it.each(["Wash around the unregistered xylophore.","Apply 1 g under supervision.","Apply 1 g below where itchy."])(
 "requires a genuine anatomical nominal rather than manufacturing a geometric or patient target: %s",s=>{
 for(const w of wires(s))for(const m of rows(w))expect(m.siteSpatialRelation,s).toBeUndefined();
});

it.each([["Inject 1 mL inside the vein at noon.","181367001","47625008"],["Inject 1 mL into muscle at noon.","362876008","78421000"],["Inject 1 mL on the right arm at noon.","53120007:272741003=24028007",undefined]] as const)(
 "retains the true compartment route, not a merely adjacent landmark, when its own label is opened: %s",(s,site,route)=>{
  for(const original of wires(s))for(const text of [s,...["en","th"].map(locale=>formatSig(original,"long",{locale,realizationMode:"normalized"}))])for(const w of wires(text)){
   const m=rows(w).find(a=>a.amounts?.[0].quantity?.value===1);expect(m?.target?.coding?.[0].code,text).toBe(site);expect(m?.route?.coding?.[0].code,text).toBe(route);
  }
});
