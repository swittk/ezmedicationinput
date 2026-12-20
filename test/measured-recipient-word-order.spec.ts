import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Instill 1 drop in left eye and right eye 2 drops daily", "left eye", "right eye", "drop"],
  ["Instill 1 drop in the left ear and right ear 2 drops daily", "left ear", "right ear", "drop"],
  ["Apply 1 g to the left arm and right arm 2 g daily", "left arm", "right arm", "g"],
  ["Instill 1 drop in left eye and 2 drops in right eye daily", "left eye", "right eye", "drop"],
  ["หยอดตาซ้าย 1 หยด และตาขวา 2 หยด วันละครั้ง", "left eye", "right eye", "drop"]
])("keeps each measured recipient's quantity in %s", (source, first, second, unit) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhirNext), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const fresh = structuredClone(wire);
    const rows = importCanonicalCourse(fresh).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.target?.text, row.amounts?.[0]?.quantity?.value, row.amounts?.[0]?.quantity?.unit,
      row.schedule?.recurrence?.frequency])).toEqual([[first, 1, unit, 1], [second, 2, unit, 1]]);
    expect(calculateTotalUnits({ dosage: fresh, orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
      timeZone: "UTC", durationValue: 14, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(42);
  }
});
