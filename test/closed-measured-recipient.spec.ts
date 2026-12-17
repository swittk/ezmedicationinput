import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const jan = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
  eventClock: { ACM: "08:00", PCV: "18:00" }, limit: 3
};

function forms(source: string) {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeUndefined();
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [fresh(result.meta.canonical.course!), fresh(result.fhir), fresh(result.fhirNext)];
}

it("binds the authored amount to the first Monday of each month", () => {
  for (const form of forms("Take 1 tablet on the first Monday of each month")) {
    const [dose] = importCanonicalCourse(form).stages[0].administrations;
    expect(dose.amounts?.[0]?.quantity?.value).toBe(1);
    expect(dose.schedule?.recurrence).toMatchObject({ dayOfWeek: ["mon"], weekdayOrdinal: 1, periodUnit: "mo" });
    expect(nextDueDoses(form, jan).map(time => time.slice(0, 10))).toEqual(["2027-01-04", "2027-02-01", "2027-03-01"]);
  }
});

it.each([
  ["before breakfast", "ACM"], ["after dinner", "PCV"]
])("keeps the authored window %s without fabricating an exact time", (words, anchor) => {
  for (const form of forms("Take 1 tablet within 30 minutes " + words + ".")) {
    const [dose] = importCanonicalCourse(form).stages[0].administrations;
    expect(dose.amounts?.[0]?.quantity?.value).toBe(1);
    expect(dose.schedule?.recurrence).toMatchObject({ anchors: [anchor], offsetMax: 30 });
    expect(() => nextDueDoses(form, jan)).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("preserves the quantified Thai dose before its clock and course", () => {
  for (const form of forms("กิน 1 เม็ดเวลา 08:00 2 วัน")) {
    const [dose] = importCanonicalCourse(form).stages[0].administrations;
    expect(dose.amounts?.[0]?.quantity?.value).toBe(1);
    expect(dose.schedule?.recurrence).toMatchObject({ clocks: ["08:00:00"], courseLength: { value: 2 } });
    expect(nextDueDoses(form, jan)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
  }
});
