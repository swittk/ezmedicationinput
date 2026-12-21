import { expect, it } from "vitest";
import { FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const lead = "Rinse the scalp once daily as needed. ";
const dose = "Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays";
it.each([
  ["morning", "Tuesday", [["tue"], undefined], [["thu"], ["tue", "thu"]]],
  ["bedtime", "Thursday", [undefined, ["thu"]], [["tue", "thu"], ["tue"]]]
] as const)("only omits the measured %s position on %s after an independent procedure", (target, day, omitted, days) => {
  const parsed = parseSig(lead + dose + ", hold the " + target + " dose on " + day + ".");
  expect(parsed.meta.leftoverText).toBeFalsy();
  const sources = [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)];
  for (const source of sources) {
    const [rinse, ...capsules] = importCanonicalCourse(JSON.parse(JSON.stringify(source))).stages.flatMap(s => s.administrations);
    expect(rinse.target?.text).toBe("scalp");
    expect(rinse.amounts?.length ?? 0).toBe(0);
    expect(rinse.asNeeded).toBe(true);
    expect(rinse.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(rinse.excludedWeekdays).toBeUndefined();
    expect(capsules.map(row => row.excludedWeekdays)).toEqual(omitted);
    expect(capsules.map(row => row.schedule?.recurrence?.dayOfWeek)).toEqual(days);
    expect(capsules.map(row => row.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
    for (const capsule of capsules) {
      expect(capsule.asNeeded).toBeUndefined();
      expect(capsule.target).toBeUndefined();
      expect(capsule.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "cap" });
    }
  }
});

it("returns the first three measured times on a page large enough to include optional wound care", () => {
  const parsed = parseSig("Clean the wound twice daily as needed. " + dose + ", hold the morning dose on Tuesday.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  const sources = [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)];
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "08:00", HS: "22:00" }, limit: 20 };
  for (const raw of sources) {
    const required = nextDueDosesDetailed(JSON.parse(JSON.stringify(raw)), query)
      .filter(point => point.administration.amounts?.[0]?.quantity?.unit === "cap");
    expect(required.slice(0, 3).map(point => point.time)).toEqual([
      "2027-01-05T22:00:00+00:00", "2027-01-07T08:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
  }
});
