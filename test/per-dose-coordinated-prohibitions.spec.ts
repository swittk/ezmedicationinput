import { expect, it } from "vitest";
import { calculateTotalUnits, EventTiming, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages } from "../src";

const regimen = "รับประทานครั้งละ 1 เม็ดตอนเช้า และ 2 เม็ดตอนเย็น";
const warning = "ห้ามบดหรือเคี้ยว";
const start = "2027-01-04T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 2,
  eventClock: { [EventTiming.Morning]: "08:00", [EventTiming.Evening]: "18:00" } };

it.each([
  [regimen + " " + warning, ["chew", "crush"]],
  [warning + " " + regimen, ["chew", "crush"]],
  [regimen + " ห้ามบด", ["crush"]]
] as const)("retains each warning on both measured recipients in %s", (source, expected) => {
  const p = parseSig(source, { locale: "th" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const copy = JSON.parse(JSON.stringify(wire));
    const { stages } = importCanonicalCourse(copy);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(2);
    for (let i = 0; i < rows.length; i++) {
      expect(rows[i].amounts?.map(a => a.quantity?.value)).toEqual([i + 1]);
      expect(rows[i].syntax?.instructionGraph?.actions?.filter(a => a.polarity === "negate")
        .map(a => a.predicate.lemma).sort()).toEqual(expected);
    }
    expect(nextDueDoses(copy, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T18:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: copy, ...query, durationUnit: FhirPeriodUnit.Day, durationValue: 7 }))
      .toMatchObject({ totalUnits: 21, unit: "tab" });
  }
});
