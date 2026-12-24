import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const timing = { from, orderedAt: from, timeZone: "UTC", limit: 3, durationValue: 3, durationUnit: FhirPeriodUnit.Day };

it.each([
  ["Take 1 tablet at 08:00 daily for 2 days otherwise, call clinic", "otherwise,", "call"],
  ["Before breakfast, take 1 tablet at 08:00 daily for 2 days; otherwise, call clinic", "otherwise,", "call"],
  ["ก่อนอาหารเช้า, รับประทาน 1 เม็ด เวลา 08:00 น. วันละ 1 ครั้ง นาน 2 วัน มิฉะนั้น, พบแพทย์", "มิฉะนั้น,", "consult"]
])("retains an unresolved alternative as advice without any invented medication condition: %s", (source, cue, next) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(wire)), rows = importCanonicalCourse(input).stages[0].administrations;
    const meds=rows.filter(r=>r.amounts?.length);expect(meds).toHaveLength(1);
    expect(meds[0].predicate).toBeUndefined();
    expect(meds[0].choice).toBeUndefined();
    expect(meds[0].asNeeded).not.toBe(true);
    expect(meds[0].amounts?.[0].quantity?.value).toBe(1);
    const graphs=rows.flatMap(r=>r.syntax?.instructionGraph?[r.syntax.instructionGraph]:[]);expect(graphs).toHaveLength(1);
    const graph=graphs[0],edge=graph.relations?.[0];
    const start = source.indexOf(cue);
    expect(edge).toMatchObject({ alternativeCue: true, text: cue, toActionIndex: 0, span: { start, end: start + cue.length } });
    expect(edge?.condition).toBeUndefined();
    expect(graph?.actions.map(a => a.predicate.lemma)).toEqual([next]);
    for (const matches of [true, false]) {
      const options = { ...timing, evaluateCondition: () => matches };
      expect(nextDueDoses(input, options)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ ...options, dosage: input })).toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  }
});
