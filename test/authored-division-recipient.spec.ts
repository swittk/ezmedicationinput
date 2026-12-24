import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2026-01-05T00:00:00Z";
const q = { from, orderedAt: from, durationValue: 3, durationUnit: "d" as const, timeZone: "UTC", limit: 4 };
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
function* publicReadings(source: string) {
  const parsed = parseSig(source);
  const versions = [parsed, ...(["th", "en"] as const).map(locale =>
    parseSig(formatSig(clone(parsed.fhirNext), "long", { locale, realizationMode: "roundtrip" })))];
  for (const p of versions)
    for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) yield clone(wire);
}

it.each([
  ["รับประทาน 600 มก. แบ่งเป็น 3 ครั้ง ทุกวัน", [200]],
  ["รับประทาน 600 มก. ต่อวัน แบ่งเป็น 3 ครั้ง", [200]],
  ["รับประทาน 100 มก. ตอนเที่ยง. รับประทาน 600 มก. แบ่งเป็น 3 ครั้ง ทุกวัน", [100, 200]],
  ["รับประทาน 600 มก. แบ่งเป็น 3 ครั้ง ทุกวัน. รับประทาน 100 มก. ตอนเที่ยง", [200, 100]],
  ["Give 100 mg at noon. Give 600 mg in 3 divided doses daily", [100, 200]]
] as const)("retains each apportioned dose and its independently measured sibling: %s", (s, expected) => {
  for (const form of publicReadings(s)) {
    const members = importCanonicalCourse(form).stages.flatMap(stage => stage.administrations);
    expect(members.map(a => a.amounts?.[0]?.quantity?.value)).toEqual(expected);
    expect(members.find(a => a.amounts?.[0]?.quantity?.value === 200)?.schedule?.recurrence)
      .toMatchObject({ frequency: 3, period: 1, periodUnit: "d" });
    const times = expected.length === 1 ? ["05T08:00", "05T14:00", "05T20:00", "06T08:00"] :
      ["05T08:00", "05T12:00", "05T14:00", "05T20:00"];
    expect(nextDueDoses(form, q)).toEqual(times.map(t => "2026-01-" + t + ":00+00:00"));
    expect(calculateTotalUnits({ ...q, dosage: form })).toMatchObject({ totalUnits: expected.length === 1 ? 1800 : 2100, unit: "mg" });
  }
});

it("retains a fixed count as a local direction when no period was authored", () => {
  for (const form of publicReadings("รับประทาน 600 มก. แบ่งเป็น 3 ครั้ง")) {
    const members = importCanonicalCourse(form).stages.flatMap(s => s.administrations);
    expect(members).toHaveLength(1);
    // 600 is the gross amount. A fixed count of three licenses 200 per part
    // but not a visit or a period. Preserve that same role in either language.
    expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 200, unit: "mg" });
    expect(members[0].syntax?.additionalInstructions?.find(i=>i.attachment==="administration")?.undatedPartitionCount).toBe(3);
    expect(members[0].schedule).toBeUndefined();
    expect(nextDueDoses(form, q)).toEqual([]);
    expect(() => calculateTotalUnits({ ...q, dosage: form })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["รับประทาน 600 มก. แบ่งเป็น 2-3 ครั้ง วันละครั้ง", "รับประทาน 600 มก. แบ่งเป็น 2 หรือ 3 ครั้ง วันละครั้ง",
  "Take 600 mg daily in two or three divided doses", "Give 600 mg daily. In 3 divided doses."])(
  "does not make an entire total executable when no division was discharged: %s", source => {
    for (const form of publicReadings(source)) {
      expect(nextDueDoses(form, q)).toEqual([]);
      expect(() => calculateTotalUnits({ ...q, dosage: form })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
    }
  });

it("does not consume an ordinary sentence period as dotted unit morphology", () => {
  for (const form of publicReadings("Daily give 100 mg. In 3 divided doses.")) {
    const rec = importCanonicalCourse(form).stages.flatMap(s => s.administrations);
    expect(rec[0].amounts?.[0]?.quantity?.value).toBeCloseTo(100 / 3);
    expect(nextDueDoses(form, q)).toEqual(["05T08:00", "05T14:00", "05T20:00", "06T08:00"]
      .map(t => "2026-01-" + t + ":00+00:00"));
    expect(calculateTotalUnits({ ...q, dosage: form })).toMatchObject({ totalUnits: 300, unit: "mg" });
  }
});
