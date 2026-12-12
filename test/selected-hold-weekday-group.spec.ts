import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";

it("keeps the whole weekday list of a hold on its selected dose position", () => {
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "08:00", NOON: "12:00", HS: "22:00" }, limit: 7 };
  for (const [phrase, excluded, mornings] of [
    ["Monday and Friday", ["mon", "fri"], ["05T08:00", "07T08:00"]],
    ["Friday and Tuesday", ["fri", "tue"], ["07T08:00"]],
    ["Monday and Thursday", ["mon", "thu"], ["05T08:00"]]
  ] as const) {
    const p = parseSig("Wash your hands. Take 1 capsule at noon and at bedtime and in the morning " +
      "on Tuesdays and Thursdays, hold the morning dose on " + phrase + ".", { locale: "en" });
    expect(p.meta.leftoverText).toBeFalsy();
    for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const dosage = JSON.parse(JSON.stringify(input));
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(1);
      const rows = stages[0].administrations;
      expect(rows.map(r => r.excludedWeekdays)).toEqual([undefined, excluded]);
      expect(rows[0].schedule?.recurrence?.anchors).toEqual(["NOON", "HS"]);
      expect(rows[0].schedule?.recurrence?.dayOfWeek).toEqual(["tue", "thu"]);
      expect(rows[1].schedule?.recurrence?.anchors).toEqual(["MORN"]);
      const hold = rows[1].syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "hold");
      expect(hold?.args).toMatchObject([{ role: "object", text: "the morning dose" }, { role: "time", text: phrase }]);
      const week = nextDueDosesDetailed(dosage, query).filter(d => d.time < "2027-01-11");
      expect(week.filter(d => d.time.slice(11, 16) === "08:00").map(d => d.time.slice(8, 16))).toEqual(mornings);
      expect(week.filter(d => d.time.slice(11, 16) !== "08:00").map(d => d.time.slice(8, 16)))
        .toEqual(["05T12:00", "05T22:00", "07T12:00", "07T22:00"]);
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 4 + mornings.length, unit: "cap" });
    }
  }
}, 30000);
