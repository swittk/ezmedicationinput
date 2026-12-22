import { expect, it } from "vitest";
import { AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
const fresh = <T>(v: T): T => JSON.parse(JSON.stringify(v));
function wires(parsed: ReturnType<typeof parseSig>) {
  return [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), fresh(parsed.fhirNext),
    fresh(toFhirR5Dosages(fresh(parsed.fhirNext)))];
}

it.each([
  ["Take 5 mL BID; Shake the bottle well, store in refrigerator.", "store in refrigerator"],
  ["Take 5 mL BID; Shake well bottle, store in refrigerator", "store in refrigerator"],
  ["Take 5 mL BID; Shake bottle well, do not store in refrigerator.", "do not store in refrigerator"],
])("retains the original preparation and separate authored wording: %s", (source, note) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  function check(wire: ReturnType<typeof wires>[number]) {
    const rows = importCanonicalCourse(wire).stages.flatMap(x => x.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.map(a => a.quantity)).toMatchObject([{ value: 5, unit: "mL" }]);
    const actions = rows[0].syntax?.instructionGraph?.actions;
    expect(actions?.map(a => a.predicate.lemma)).toEqual(["shake"]);
    expect(actions?.[0].args.map(a => [a.role, a.conceptId])).toEqual([
      [AdviceArgumentRole.Container, "bottle"], [AdviceArgumentRole.Manner, "thoroughly"]
    ]);
    expect(rows[0].schedule?.recurrence?.frequency).toBe(2);
    expect(nextDueDoses(wire, query)).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00",
      "2027-01-05T08:00:00+00:00", "2027-01-05T20:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ dosage: wire, ...query })).toMatchObject({ totalUnits: 20, unit: "mL" });
  }
  for (const wire of wires(parsed)) {
    check(wire);
    for (const locale of ["en", "th"] as const) {
      const text = formatSig(wire, "long", { locale, realizationMode: "normalized" });
      expect(text.toLowerCase().split(note)).toHaveLength(2);
      const cold = parseSig(text, { locale });
      expect(cold.meta.leftoverText).toBeFalsy();
      for (const original of wires(cold)) {
        check(original);
        expect(formatSig(original, "long", { locale, realizationMode: "normalized" }).toLowerCase().split(note)).toHaveLength(2);
      }
    }
  }
});
