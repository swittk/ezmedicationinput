import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,calculateTotalUnits,toFhirR5Dosages,FhirPeriodUnit} from "../../src";
function wires(s:string){
  const p=parseSig(s);
  return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)];
}
const q={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:7,durationUnit:FhirPeriodUnit.Day};
it.each([
  ["Instill 1 drop in each eye twice daily.","54485002","40638003",28],
  ["Apply 1 g to each eye daily.","54485002","40638003",14],
  ["Apply 1 g to both eyes daily.","54485002","40638003",7],
  ["Instill 2 drops in the left ear at bedtime.","10547007","89644007",14],
  ["Apply 1 g to the right arm at 08:00.","6064005","53120007:272741003=24028007",7],
  ["Inject 1 mL in the right arm daily.",undefined,"53120007:272741003=24028007",7]
] as const)("keeps the selected anatomical Route and actual Amount on each carrier: %s",(s,route,code,total)=>{
  const originals=wires(s),labels=new Set<string>();
  for(const w of originals)for(const locale of ["en","th"])labels.add(formatSig(w,"long",{locale,realizationMode:"normalized"}));
  for(const w of [...originals,...Array.from(labels).flatMap(wires)]){
    const rows=importCanonicalCourse(w).stages.flatMap(stage=>stage.administrations);
    const measured=rows.filter(r=>r.amounts?.length);
    expect(measured).toHaveLength(1);
    expect(measured[0].target?.coding?.[0].code).toBe(code);
    expect(measured[0].route?.coding?.[0].code).toBe(route);
    expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(total);
  }
});
it("cannot turn unmeasured ocular care or an incompatible explicit oral route into drop orders",()=>{
  for(const w of wires("Wash both eyes at 08:00."))expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(0);
  for(const w of wires("Take 1 tablet orally in each eye at noon.")){
    const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
    expect(rows.some(r=>r.route?.coding?.some(c=>c.code==="54485002")&&r.amounts?.length)).toBe(false);
  }
});
