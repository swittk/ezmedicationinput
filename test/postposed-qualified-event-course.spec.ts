import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC",
  eventClock: { CM: "08:00", CD: "12:00", CV: "18:00" }, durationValue: 7, durationUnit: FhirPeriodUnit.Day };

it.each([
  { head: (n: number) => "Take " + n + (n === 1 ? " tablet daily" : " tablets daily"),
    timing: "after breakfast or lunch or dinner 15-30 minutes", tail: "for 7 days", days: 7 },
  { head: (n: number) => "กิน " + n + " เม็ด", timing: "หลังอาหารเช้าหรือเย็น 30-60 นาที", tail: "เป็นเวลา 3 วัน", days: 3 },
])("keeps the authored course reviewable beside its uncomputable displacement ($days days)", ({ head, timing, tail, days }) => {
  const counts = [1, 2, 3, 4];
  const source = counts.map(n => head(n) + " " + timing + " " + tail + ".").join(" ");
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts?.[0]?.quantity.value)).toEqual(counts);
    expect(members.map(member => member.provisionalSchedule?.recurrence?.courseLength?.value)).toEqual(counts.map(() => days));
    for (const member of members) {
      expect(member.schedule).toBeUndefined();
      expect(member.provisionalSchedule?.recurrence?.anchors ?? []).toHaveLength(0);
      expect(member.additionalInstructions?.some(instruction => instruction.text === timing)).toBe(true);
    }
    expect(nextDueDosesDetailed(dosage, { ...query, limit: 12 })).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
