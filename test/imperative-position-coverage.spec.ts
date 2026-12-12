import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 3 };
function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, structuredClone(p.fhir),
    structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["every morning every week", 1, "wk", "01-08", false],
  ["every morning weekly", 1, "wk", "01-08", false],
  ["every morning every 2 weeks", 2, "wk", "01-15", false],
  ["every morning every month", 1, "mo", "02-01", false],
  ["every morning every week PRN", 1, "wk", "01-08", true],
  ["every morning for 3 days every week", 1, "wk", "", false],
  ["every morning at 08:00 every week", 1, "wk", "01-08", false],
  ["every night every week", 1, "wk", "01-08", false],
  ["every morning weekly for pain", 1, "wk", "01-08", true],
  ["every morning every 2 days", 2, "d", "01-03", false]
] as const)("keeps the complete second imperative's calendar in %s", (tail, period, periodUnit, next, prn) => {
  for (const dosage of views("Take 1 tablet now, take 2 tablets " + tail)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(rows[0].schedule?.recurrence?.courseLength).toBeUndefined();
    expect(rows[1].amounts?.[0].quantity?.value).toBe(2);
    expect(rows[1].schedule?.recurrence).toMatchObject({ period, periodUnit });
    if (!next) expect(rows[1].schedule?.recurrence?.courseLength?.value).toBe(3);
    const time = tail.includes("night") ? "T21:00" : "T08:00";
    const due = nextDueDosesDetailed(dosage, query);
    expect(due.map(d => d.time.slice(5, 16))).toEqual(
      ["01-01T00:00", "01-01" + time, ...(next ? [next + time] : [])]);
    expect(due.map(d => d.asNeeded)).toEqual([false, prn, ...(next ? [prn] : [])]);
    expect(calculateTotalUnits({ ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day, dosage }).totalUnits)
      .toBe(periodUnit === "d" ? 5 : 3);
  }
});

it("retains both coordinated positions with the weekly period", () => {
  for (const dosage of views("Take 1 tablet now, take 2 tablets every morning and evening weekly")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows[1].schedule?.recurrence).toMatchObject({ period: 1, periodUnit: "wk", anchors: ["MORN", "EVE"] });
  }
});

it("keeps the Thai meal offset with the second measured dose", () => {
  for (const dosage of views("กิน 1 เม็ดทันที, กิน 2 เม็ด ก่อนอาหาร 30 นาที")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(rows[1].schedule?.recurrence).toMatchObject({ anchors: ["AC"], offset: 30 });
    expect(nextDueDosesDetailed(dosage, query).map(d => d.time.slice(11, 16))).toEqual(["00:00", "07:30", "12:00"]);
  }
});
