import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC",
  eventClock: { MORN: "08:00", PCM: "09:00", HS: "22:00" }, limit: 16,
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };
function views(source: string, complete = true) {
  const parsed = parseSig(source);
  if (complete) expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
    structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course))];
}

it.each([
  ["Take 2 capsules in the morning and after breakfast on Tuesdays and Thursdays, hold the morning dose on Tuesday.",
    ["07T08:00", "07T09:00"]],
  ["Take 2 capsules after breakfast and in the morning on Tuesdays and Thursdays, hold the morning dose on Tuesday.",
    ["07T08:00", "07T09:00"]],
  ["Take 2 capsules in the morning and after breakfast and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.",
    ["05T22:00", "07T08:00", "07T09:00", "07T22:00"]],
  ["กิน 2 แคปซูล ตอนเช้าและหลังอาหารเช้า วันอังคารและวันพฤหัสบดี ให้งดยามื้อเช้าวันอังคาร",
    ["07T08:00", "07T09:00"]]
] as const)("applies the original weekday restriction to every position named by the selected target in %s", (source, slots) => {
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.schedule?.recurrence?.anchors ?? []).sort())
      .toEqual((slots.length > 2 ? ["HS", "MORN", "PCM"] : ["MORN", "PCM"]).sort());
    expect(rows.every(row => row.amounts?.[0]?.quantity?.value === 2 && !row.asNeeded)).toBe(true);
    const week = nextDueDosesDetailed(dosage, query).filter(point => point.time < "2027-01-11");
    expect(week.map(point => point.time.slice(8, 16))).toEqual(slots);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({
      totalUnits: slots.length * 2, unit: "cap", quantityKind: "scheduled"
    });
  }
});

it.each(["the morning dose on Saturday", "the noon dose on Tuesday"])(
  "does not suppress the matched morning-time group for an unmatched warning (%s)", warning => {
    const text = "Take 2 capsules in the morning and after breakfast on Tuesdays and Thursdays, hold " + warning + ".";
    for (const dosage of views(text)) {
      const week = nextDueDosesDetailed(dosage, query).filter(point => point.time < "2027-01-11");
      expect(week.map(point => point.time.slice(8, 16))).toEqual(["05T08:00", "05T09:00", "07T08:00", "07T09:00"]);
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 8, unit: "cap" });
    }
  });

it("does not turn alternatives or a guarded withholding into unconditional administration or omission", () => {
  const base = "Take 2 capsules in the morning and after breakfast on Tuesdays and Thursdays, hold the morning dose on Tuesday";
  for (const [text, code] of [
    [base.replace("and after breakfast", "or after breakfast") + ".", "alternative-choice-required"],
    [base + " if dizzy.", "condition-allocation-unresolved"]
  ] as const) {
    for (const dosage of views(text, false))
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code }));
  }
});
