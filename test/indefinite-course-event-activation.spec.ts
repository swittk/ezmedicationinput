import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4,
  durationValue: 3, durationUnit: FhirPeriodUnit.Day };
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

it.each([
  { authored: "starting at a dialysis session", code: "108241001", start: true },
  { authored: "from an haemodialysis session at 09:30", code: "302497006", start: true },
  { authored: "until a dialysis session at 09:30", code: "108241001", start: false }
])("keeps the declared treatment event in $authored non-executable without an offset", ({ authored, code, start }) => {
  for (const standalone of [false, true]) {
    const parsed = parseSig((standalone ? "" : "Take 3 tablets at 07:00. ") + "Take 2 tablets daily " + authored);
    expect(parsed.meta.leftoverText).toBeFalsy();
    const r6 = fresh(parsed.fhirNext);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.meta.canonical.course!),
      fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))]) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual(standalone ? [2] : [3, 2]);
      if (!standalone) {
        expect(members[0].schedule?.recurrence?.clocks).toEqual(["07:00:00"]);
        expect(members[0].phaseStart).toBeUndefined();
        expect(members[0].phaseEnd).toBeUndefined();
      }
      const actual = members[members.length - 1];
      const boundary = start ? actual.phaseStart ?? course.stages[0].start : actual.phaseEnd ?? course.stages[0].end;
      expect(boundary).toMatchObject({ anchor: "coded-event", description: authored,
        contextCode: { coding: [expect.objectContaining({ code })] } });
      expect(actual.schedule?.recurrence?.clocks).toBeUndefined();
      expect(() => nextDueDoses(input, query)).toThrow(/requires a treatment-start offset/);
      expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrow(/requires a treatment-start offset/);
    }
  }
});

it("preserves a separately authored standing clock without executing before the declared start", () => {
  const parsed = parseSig("Take 3 tablets at 07:00. Take 2 tablets daily at 09:30 starting at a dialysis session");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
    const [earlier, later] = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(earlier.schedule?.recurrence?.clocks).toEqual(["07:00:00"]);
    expect(later.schedule?.recurrence?.clocks).toEqual(["09:30:00"]);
    expect(later.phaseStart).toMatchObject({ anchor: "coded-event", description: "starting at a dialysis session" });
    expect(() => nextDueDoses(input, query)).toThrow(/requires a treatment-start offset/);
  }
});
