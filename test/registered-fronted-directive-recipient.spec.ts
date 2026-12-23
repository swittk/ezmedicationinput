import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const q = {from:"2026-01-05T00:00:00Z",orderedAt:"2026-01-05T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:2};
function wires(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)];
}
it.each([
  ["If irritated do wash face", "Take 1 tablet at noon"],
  ["ถ้าระคายเคืองให้ล้างใบหน้า", "รับประทาน 1 เม็ด ตอนเที่ยง"]
])("keeps the guarded procedure on its own site, outside the real noon administration: %s", (care, tablet) => {
  for (const source of [care, care+". "+tablet, tablet+". "+care]) {
    const input = parseSig(source), labels = new Set<string>();
    for (const original of wires(input)) for (const locale of ["en","th"] as const)
      labels.add(formatSig(structuredClone(original),"long",{locale,realizationMode:"normalized"}));
    for(const p of [input, ...Array.from(labels, l=>parseSig(l))]) for(const wire of wires(p)){
      const rows=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations);
      const guards=rows.flatMap(a=>a.syntax?.instructionGraph?.relations?.filter(r=>r.kind==="if")
        .map(r=>[r.condition && "coding" in r.condition ? r.condition.coding?.code : undefined,
          a.syntax?.instructionGraph?.actions[r.toActionIndex!]?.predicate.lemma])??[]);
      expect(guards).toEqual([["257553007","wash"]]);
      expect(rows.flatMap(a=>a.amounts?.map(v=>[v.quantity.value,v.quantity.unit])??[])).toEqual(source===care?[]:[[1,"tab"]]);
      expect(nextDueDoses(wire,q).map(t=>t.slice(11,16))).toEqual(source===care?[]:["12:00","12:00"]);
      expect(calculateTotalUnits({...q,dosage:wire}).totalUnits).toBe(source===care?0:2);
    }
  }
});
