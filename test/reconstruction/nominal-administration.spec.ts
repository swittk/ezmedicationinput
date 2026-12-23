import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits} from "../../src";
import {tokenize} from "../../src/parser";import {ParserState} from "../../src/parser-state";
import {families,install} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
const days={orderedAt:"2027-01-04",from:"2027-01-04",durationValue:2,durationUnit:"d" as const,timeZone:"UTC"};
function wires(raw:string){const p=parseSig(raw);return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(w=>JSON.parse(JSON.stringify(w)));}
it.each([["1 tab PO daily",1,2],["PO 2 tablets at noon",2,4],["1 เม็ด ทางปาก วันละครั้ง",1,2],["5 mL orally every 8 hours",5,30]] as const)("prescribes the actual nominal %s on its explicit route with no invented lexical Action",(raw,dose,n)=>{
 const views=wires(raw);for(const w of views){const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(x=>x.amounts?.length)!;
  expect(a.amounts[0].quantity?.value).toBe(dose);expect(a.route?.coding?.[0]?.code).toBe("26643006");expect(a.method?.coding?.length??0).toBe(0);expect(calculateTotalUnits({...days,dosage:w}).totalUnits).toBe(n);}
 const labels=new Set(views.flatMap(w=>["en","th"].map(locale=>formatSig(w,"long",{locale,realizationMode:"normalized"}))));
 for(const s of labels)for(const w of wires(s)){const row=importCanonicalCourse(w).stages.flatMap(x=>x.administrations).find(x=>x.amounts?.length)!;
  expect(row.amounts[0].quantity?.value).toBe(dose);expect(row.route?.coding?.[0]?.code).toBe("26643006");expect(calculateTotalUnits({...days,dosage:w}).totalUnits).toBe(n);}
});
it("does not manufacture a positive nominal from a ceiling, negation, unresolved substance, missing route or a counted visit",()=>{
 for(const raw of ["2 tablets","2 days PO","2 doses PO daily","0 tablets PO daily","maximum 2 tablets PO daily","Do not take 2 tablets orally at noon","2 tablets PO in 30 mL water"])for(const w of wires(raw)){
  expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length),raw).toEqual([]);
 }
});
it("retains each selected original numeric argument as its own time owner across structurally equal adjacent prescriptions",()=>{
 const source="1 tablet PO at 08:00. 1 tablet PO at 20:00.",tokens=tokenize(source),parse=install(families,[completedUtterance]);
 const found=parse({tokens,state:new ParserState(source,tokens),limit:tokens.length,dateSpans:[]}).best(completedUtterance)!.value.members;
 expect(found).toHaveLength(2);expect(found[0].administration!.nominal).not.toBe(found[1].administration!.nominal);
 for(const [i,m] of found.entries()){const owner=m.administration!.nominal;expect(owner).toBeDefined();expect(m.administration!.owner).toBeUndefined();
  expect(m.synsem.valence.temporal?.constraints?.every(c=>c.nominalOwner===owner&&!c.owner)).toBe(true);expect(m.synsem.head.schedule?.timeOfDay?.[0]).toContain(i?"20:00":"08:00");}
});
it("does not transfer the nominal amount to an adjacent positive care instruction",()=>{
 const raw="1 tablet PO at noon then Wash hands.",original=wires(raw);
 const labels=new Set(original.flatMap(w=>["en","th"].map(locale=>formatSig(w,"long",{locale,realizationMode:"normalized"}))));
 for(const w of [...original,...Array.from(labels).flatMap(wires)]){
  const parsed=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),dosed=parsed.filter(a=>a.amounts?.length);
  expect(dosed).toHaveLength(1);expect(dosed[0].amounts![0].quantity?.value).toBe(1);expect(calculateTotalUnits({...days,dosage:w}).totalUnits).toBe(2);
  expect(parsed.flatMap(x=>x.syntax?.instructionGraph?.actions??[]).some(x=>x.predicate.lemma==="wash")).toBe(true);
 }
});
