import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";

it("retains a disjoint daypart instruction without excluding any measured dose", () => {
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", limit: 8,
    eventClock: { MORN: "08:00", NOON: "12:00", HS: "22:00" },
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const [amount, day, unit, quantity] of [
    ["1 capsule", "Friday", "cap", 1],
    ["2 capsules by mouth", "Thursday", "cap", 2],
    ["2 tablets orally", "Friday", "tab", 2]
  ] as const) {
    const p = parseSig("Wash your hands. Take " + amount + " at noon and at bedtime and in the morning " +
      "on Tuesdays and Thursdays, hold the evening dose on " + day + ".", { locale: "en" });
    expect(p.meta.leftoverText).toBeFalsy();
    for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const dosage = JSON.parse(JSON.stringify(input));
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(1);
      const rows = stages[0].administrations;
      let holds = 0;
      for (const row of rows) {
        expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "26643006" }));
        expect(row.amounts?.[0].quantity).toMatchObject({ value: quantity, unit });
        expect(row.schedule?.recurrence?.dayOfWeek).toEqual(["tue", "thu"]);
        expect(row.excludedWeekdays).toBeUndefined();
        for (const action of row.syntax?.instructionGraph?.actions ?? []) {
          if (action.predicate.lemma !== "hold") continue;
          expect(action.args).toMatchObject([{ role: "object", text: "the evening dose" }, { role: "time", text: day }]);
          holds++;
        }
      }
      expect(holds).toBe(1);
      const week = nextDueDosesDetailed(dosage, query).filter(d => d.time < "2027-01-11");
      expect(week.map(d => d.time.slice(8, 16))).toEqual([
        "05T08:00", "05T12:00", "05T22:00", "07T08:00", "07T12:00", "07T22:00"
      ]);
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: quantity * 6, unit });
    }
  }
}, 30000);
