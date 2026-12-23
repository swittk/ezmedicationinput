import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
const q={from:"2026-01-05T00:00:00Z",orderedAt:"2026-01-05T00:00:00Z",timeZone:"UTC",durationValue:3,durationUnit:"d" as const,limit:4};
it.each([
  "Take 100 mg at noon. Take 600 mg in 3 divided doses daily.",
  "รับประทาน 100 มก. ตอนเที่ยง. รับประทาน 600 มก. แบ่งเป็น 3 ครั้ง วันละครั้ง"
])("renders independently owned administrations through group-only source metadata in %s", input=>{
  const parsed=parseSig(input);
  for(const raw of [parsed.meta.canonical.course!,parsed.fhir,parsed.fhirNext,toFhirR5Dosages(parsed.fhirNext)]) for(const locale of ["en","th"] as const){
    const label=formatSig(structuredClone(raw),"long",{locale,realizationMode:"normalized"});
    const p=parseSig(label);
    for(const w of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]) {
      const live=structuredClone(w);
      const rows=importCanonicalCourse(live).stages.flatMap(s=>s.administrations);
      expect(rows.flatMap(r=>r.amounts?.map(x=>x.quantity.value)??[])).toEqual([100,200]);
      expect(nextDueDoses(live,q).map(v=>v.slice(11,16))).toEqual(["08:00","12:00","14:00","20:00"]);
      expect(calculateTotalUnits({...q,dosage:live}).totalUnits).toBe(2100);
    }
  }
});
it("renders a genuine edit from the current row, not its older source wording",()=>{
 const p=parseSig("Take 100 mg at noon. Take 600 mg in 3 divided doses daily.");
 const rows=structuredClone(p.fhir);rows[1].doseAndRate![0].doseQuantity!.value=250;
 for(const locale of ["en","th"] as const) {
   const text=formatSig(rows,"long",{locale,realizationMode:"normalized"}),cold=parseSig(text);
   expect(importCanonicalCourse(cold.fhirNext).stages.flatMap(s=>s.administrations.flatMap(a=>a.amounts?.map(x=>x.quantity.value)??[]))).toEqual([100,250]);
   expect(calculateTotalUnits({...q,dosage:cold.fhirNext}).totalUnits).toBe(2550);
 }
});
