import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
it.each([
  "Take 1 tablet at 12:00 do not take with food. Then 2 tablets at 16:00; do not take with food",
  "Take 1 tablet at 12:00 do not take with food, then take 2 tablets at 16:00; do not take with food",
  "กิน 1 เม็ดเวลา 12:00 ห้ามกินพร้อมอาหาร แล้ว 2 เม็ดเวลา 16:00; ห้ามกินพร้อมอาหาร"
])("keeps both authored clocks and both authored warning occurrences in %s", source => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const inputs = [
    parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)
  ];
  for (const value of inputs) {
    const members = importCanonicalCourse(value).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts?.[0]?.quantity.value)).toEqual([1, 2]);
    const warnings = new Set<string>();
    for (const member of members) for (const frame of member.syntax?.instructionGraph?.actions ?? [])
      if (frame.polarity === "negate" && frame.authoredOccurrenceId) warnings.add(frame.authoredOccurrenceId);
    expect(warnings.size).toBe(2);
    expect(nextDueDosesDetailed(value, query).map(item => [
      item.time.slice(11, 16), item.administration.amounts?.[0]?.quantity.value
    ])).toEqual([["12:00", 1], ["16:00", 2], ["12:00", 1], ["16:00", 2]]);
    expect(calculateTotalUnits({ dosage: value, ...query })).toMatchObject({ totalUnits: 6, unit: "tab" });
  }
});
