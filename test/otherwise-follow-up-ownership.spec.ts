import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

function views(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [parsed.meta.canonical.course!, wire(parsed.fhir), wire(parsed.fhirNext), wire(toFhirR5Dosages(parsed.fhir, parsed.course))];
}

const start = "2027-01-04T00:00:00Z";
const base = { from: start, orderedAt: start, timeZone: "UTC", limit: 3, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
it.each([
  ["Take 1 tablet at 08:00 daily for 2 days only if fasting otherwise, call clinic", "fasting", "call"],
  ["ถ้าชีพจร < 60, รับประทาน 1 เม็ด เวลา 08:00 น. วันละ 1 ครั้ง นาน 2 วัน มิฉะนั้น: พบแพทย์", "ชีพจร", "consult"]
])("the medication and a nonmedication alternative answer opposite sides of their own predicate: %s", (source, condition, followUp) => {
  for (const input of views(source)) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].predicate).toMatchObject({ name: condition });
    const graph = rows[0].syntax?.instructionGraph;
    const edge = graph?.relations?.find(r => r.kind === "unless" && r.condition?.text?.includes(condition));
    expect(edge?.toActionIndex === undefined ? undefined : graph?.actions[edge.toActionIndex]?.predicate.lemma).toBe(followUp);
    for (const matches of [true, false]) {
      const query = { ...base, evaluateCondition: () => matches };
      expect(nextDueDoses(input, query)).toEqual(matches ? ["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"] : []);
      expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: matches ? 2 : 0, unit: "tab" });
    }
  }
});

it("an otherwise branch prescribing a second amount is still a separate administration", () => {
  for (const input of views("Take 1 tablet at 08:00 daily for 2 days only if fasting otherwise take 2 tablets at 15:00 daily for 2 days")) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["15:00:00"]]);
    expect(rows[0].predicate).toMatchObject({ kind: "state", name: "fasting" });
    expect(rows[1].predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "fasting" } });
  }
});

it("a separate subsequent call does not acquire an alternative condition", () => {
  for (const input of views("Take 1 tablet at 08:00 daily for 2 days only if fasting; then call clinic")) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(1);
    const graph = rows[0].syntax?.instructionGraph;
    expect(rows[0].predicate).toMatchObject({ kind: "state", name: "fasting" });
    expect(graph?.actions.some(a => a.predicate.lemma === "call")).toBe(true);
    expect(graph?.relations?.some(r => r.kind === "unless") ?? false).toBe(false);
  }
});
