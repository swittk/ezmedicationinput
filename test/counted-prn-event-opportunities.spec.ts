import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, lintSig,
  nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const start = "2027-01-02T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
const code = "frequency-clock-count-conflict";
const review = expect.objectContaining({ code });
function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)];
}

it.each([
  "Take 1 tablet once daily before breakfast and dinner as needed for pain",
  "Take 1 tablet once daily as needed for pain before breakfast and dinner",
  "Take 1 tablet as needed for pain once daily before breakfast and dinner",
  "Take 1 tablet once daily in the morning and evening as needed",
  "Take 1 tablet once daily before breakfast and at bedtime if needed",
  "Take 1 tablet once daily at 08:00 and before dinner as needed for pain",
  "Take 1 tablet once daily at 08:00 and 20:00 as needed for pain",
  "กิน 1 เม็ด วันละครั้ง ก่อนอาหารเช้าและเย็น เมื่อปวด",
  "กิน 1 เม็ด วันละ 1 ครั้ง เวลา 08:00 และก่อนอาหารเย็น เมื่อปวด"
])("keeps the stated count and PRN condition when positions conflict in %s", source => {
  const parsed = parseSig(source);
  expect(parsed.warnings.filter(w => w.includes(code))).toHaveLength(1);
  expect(lintSig(source).issues.filter(issue => issue.message.includes(code))).toHaveLength(1);
  for (const input of views(parsed)) {
    const saved = JSON.stringify(input);
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.asNeeded).toBe(true);
    const recurrence = member.schedule!.recurrence!;
    expect(recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(recurrence.occurrenceCap).toBeUndefined();
    expect((recurrence.anchors?.length ?? 0) + (recurrence.clocks?.length ?? 0)).toBe(2);
    const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(label).toContain("once daily");
    expect(label).toContain("as needed");
    expect(() => nextDueDoses(input, query)).toThrowError(review);
    expect(() => nextDueDosesDetailed(input, query)).toThrowError(review);
    expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(review);
    expect(JSON.stringify(input)).toBe(saved);
  }
});

it.each([
  ["at most once daily before breakfast and dinner as needed for pain", 1],
  ["before breakfast and dinner as needed for pain, max 1 tablet daily", 1],
  ["at most once daily at 08:00 and 20:00 as needed for pain", 1],
  ["twice daily before breakfast and dinner as needed for pain", 2],
  ["every day before breakfast and dinner as needed for pain", 2],
  ["before breakfast and dinner as needed for pain", 2]
] as const)("preserves the stated PRN opportunities and only their actual caps in %s", (tail, maximum) => {
  const result = parseSig("Take 1 tablet " + tail);
  expect(result.warnings.some(w => w.includes(code))).toBe(false);
  for (const input of views(result)) {
    expect(importCanonicalCourse(input).stages[0].administrations[0].asNeeded).toBe(true);
    const due = nextDueDoses(input, query);
    expect(due).toHaveLength(2);
    expect(due[1].slice(8, 10)).toBe(maximum === 1 ? "03" : "02");
    expect(nextDueDosesDetailed(input, query).map(d => d.time)).toEqual(due);
    expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({
      totalUnits: maximum, unit: "tab", quantityKind: "maximum"
    });
  }
});

it("does not collapse an unresolved PRN choice", () => {
  const p = parseSig("Take 1 tablet once daily before breakfast or dinner as needed for pain");
  expect(p.warnings.some(w => w.includes(code))).toBe(false);
  for (const input of views(p))
    expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
});
