import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const start = "2027-01-02T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day };
const conflict = "frequency-clock-count-conflict";

function views(text: string) {
  const p = parseSig(text);
  expect(p.warnings.some(w => w.includes(conflict))).toBe(false);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["Take 1 tablet every day before breakfast and dinner", ["ACM", "ACV"]],
  ["Take 1 tablet daily before breakfast and dinner", ["ACM", "ACV"]],
  ["Take 1 tablet every 1 day in the morning and evening", ["MORN", "EVE"]],
  ["Take 1 tablet before breakfast and at bedtime every day", ["ACM", "HS"]],
  ["Take 1 tablet every day at breakfast, lunch and dinner", ["CM", "CD", "CV"]],
  ["Take 1 tablet every day before and after breakfast", ["ACM", "PCM"]],
  ["กิน 1 เม็ด ทุกวัน ก่อนอาหารเช้าและเย็น", ["ACM", "ACV"]],
  ["กิน 1 เม็ด ทุก 1 วัน ก่อนอาหารเช้าและเย็น", ["ACM", "ACV"]]
] as const)("distributes the daily period over its selected event positions in %s", (source, anchors) => {
  for (const input of views(source)) {
    const saved = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.schedule?.recurrence).toMatchObject({ frequency: anchors.length, anchors, period: 1, periodUnit: "d" });
    expect(member.schedule?.code?.coding?.[0].code).not.toBe("QD");
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).not.toContain("once daily");
    expect(th).not.toMatch(/วันละ(?:\s*1\s*)?ครั้ง/u);
    const options = { ...query, limit: anchors.length + 1, eventClock: { MORN: "07:00", EVE: "18:00" } };
    const due = nextDueDoses(input, options);
    expect(due.map(date => date.slice(8, 10))).toEqual([...anchors.map(() => "02"), "03"]);
    expect(nextDueDosesDetailed(input, options).map(item => item.time)).toEqual(due);
    expect(calculateTotalUnits({ dosage: input, ...options })).toMatchObject({
      totalUnits: anchors.length, unit: "tab", quantityKind: "scheduled"
    });
    expect(JSON.stringify(input)).toBe(saved);
  }
});

it("retains a shared shift and the original daily period for both meals", () => {
  for (const input of views("Take 1 tablet every day 30 minutes before breakfast and dinner")) {
    const options = { ...query, limit: 2, eventClock: { CM: "08:00", CV: "18:30" } };
    expect(nextDueDoses(input, options)).toEqual(["2027-01-02T07:30:00+00:00", "2027-01-02T18:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...options }).totalUnits).toBe(2);
  }
});

it("keeps a PRN period optional and avoids introducing a once-daily ceiling", () => {
  for (const input of views("Take 1 tablet every day before breakfast and dinner as needed for pain")) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.asNeeded).toBe(true);
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, anchors: ["ACM", "ACV"] });
    expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 2, quantityKind: "maximum" });
  }
});

it("keeps alternatives unresolved and a qualified meal singular", () => {
  for (const input of views("Take 1 tablet every day before breakfast or dinner"))
    expect(() => nextDueDoses(input, { ...query, limit: 2 })).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  for (const input of views("Take 1 tablet every day in the morning before breakfast"))
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(1);
});

it("does not replace the stated count with the number of events", () => {
  for (const text of ["Take 1 tablet once daily before breakfast and dinner",
    "Take 1 tablet twice daily before breakfast, lunch and dinner", "กิน 1 เม็ด วันละครั้ง ก่อนอาหารเช้าและเย็น"]) {
    const p = parseSig(text);
    expect(p.warnings.filter(w => w.includes(conflict))).toHaveLength(1);
    expect(() => calculateTotalUnits({ dosage: p.meta.canonical.course!, ...query })).toThrowError(expect.objectContaining({ code: conflict }));
  }
});

it.each([
  ["Take 1 tablet twice daily every day before breakfast, lunch and dinner", 2, ["ACM", "ACD", "ACV"]],
  ["กิน 1 เม็ด ทุกวัน วันละครั้ง ก่อนอาหารเช้าและเย็น", 1, ["ACM", "ACV"]]
] as const)("keeps the separate explicit count alongside a daily period in %s", (source, frequency, anchors) => {
  const p = parseSig(source);
  for (const input of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)])
    expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence).toMatchObject({ frequency, anchors });
});
