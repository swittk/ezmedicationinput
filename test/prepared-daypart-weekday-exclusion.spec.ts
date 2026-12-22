import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages
} from "../src";

it("keeps the other prepared positions when an authored semicolon introduces the Monday bedtime Hold", () => {
  const source = "ละลาย 1 เม็ดในน้ำ แล้วดื่มตอนเช้าและก่อนนอน วันจันทร์และวันพุธ; งดยามื้อก่อนนอนวันจันทร์";
  const parsed = parseSig(source, { locale: "th" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  const from = "2027-01-04T00:00:00Z";
  const options = { from, orderedAt: from, timeZone: "UTC", limit: 8,
    eventClock: { MORN: "08:00", HS: "22:00" } };
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    const [morning, bedtime] = members;
    expect(morning.schedule?.recurrence).toMatchObject({ anchors: ["MORN"], dayOfWeek: ["mon", "wed"] });
    expect(bedtime.schedule?.recurrence).toMatchObject({ anchors: ["HS"], dayOfWeek: ["wed"] });
    for (const row of members) {
      expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.predicate).toBeUndefined();
      expect(row.asNeeded).not.toBe(true);
    }
    expect(nextDueDoses(input, options).filter(event => event < "2027-01-11")).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-06T08:00:00+00:00", "2027-01-06T22:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 3, unit: "tab" });
  }
});
