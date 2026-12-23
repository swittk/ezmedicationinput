import {it,expect} from "vitest";
import {calculateTotalUnits,nextDueDoses,parseSig,importCanonicalCourse,formatSig,toFhirR5Dosages} from "../../src/index";
function wires(s:string){const p=parseSig(s);return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];}
function measures(w:ReturnType<typeof wires>[number]){return importCanonicalCourse(w).stages.flatMap(s=>s.administrations);}
it.each(["Apply 1 g to skin where itchy at noon.","Apply 1 g to skin where there is bruising at noon.","ทา 1 กรัม ที่ผิวหนังที่คัน ตอนเที่ยง."])("retains a site-local state without making it a medication guard or part of the next dose: %s",s=>{
 for(const w of wires(s)){
  const go=(dst:typeof w,l:string)=>{const a=measures(dst),m=a.find(m=>m.amounts?.some(v=>v.quantity?.value===1));expect(m,l).toBeDefined();
   expect(m?.target?.coding?.[0].code,l).toBe("181469002");const restrictions=m?.syntax?.site?.restrictions;expect(restrictions,l).toHaveLength(1);expect(restrictions?.[0].relation,l).toBe("where");expect(restrictions?.[0].predicate.lemma,l).toBeTruthy();
   expect(m?.asNeeded,l).toBeUndefined();const env={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationUnit:"d" as const,durationValue:2,limit:2};expect(calculateTotalUnits({...env,dosage:dst}).totalUnits,l).toBe(2);expect(nextDueDoses(dst,env).map(x=>new Date(x).getUTCHours()),l).toEqual([12,12]);};
  go(w,s);
  for(const locale of ["en","th"]){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const cold of wires(label))go(cold,label);}
 }
});
it("does not change a plain site/medication PRN or license an unattached relative as an administration",()=>{
 const a=measures(wires("Take 1 tablet at noon as needed for pain.")[0])[0];expect(a.syntax?.site?.restrictions??[]).toHaveLength(0);expect(a.amounts?.[0].quantity?.value).toBe(1);
 expect(measures(wires("where itchy")[0]).flatMap(m=>m.amounts??[])).toHaveLength(0);
});