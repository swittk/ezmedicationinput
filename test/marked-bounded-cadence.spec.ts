import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages,
} from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 40, durationValue: 10, durationUnit: FhirPeriodUnit.Day };

function verify(result: ReturnType<typeof parseSig>, frequency: number, anchor: readonly string[] | undefined, guarded = false) {
  expect(result.meta.leftoverText).toBeFalsy();
  for (const original of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhirNext)]) {
    const wire = structuredClone(original);
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    const recurrence = rows[0].schedule?.recurrence;
    expect(recurrence).toMatchObject({
      frequency, period: 1, periodUnit: FhirPeriodUnit.Day, courseLength: { value: 5 },
    });
    expect(recurrence?.courseLength?.code ?? recurrence?.courseLength?.unit).toBe(FhirPeriodUnit.Day);
    expect(recurrence?.anchors).toEqual(anchor);
    if (guarded) {
      expect(rows[0].predicate).toMatchObject({
        kind: "not", condition: { kind: "state", finding: { code: "404640003" } },
      });
      const disabled = { ...query, evaluateCondition: () => false };
      expect(nextDueDosesDetailed(wire, disabled)).toEqual([]);
      expect(calculateTotalUnits({ ...disabled, dosage: wire, durationValue: 10, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(0);
    }
    const enabled = guarded ? { ...query, evaluateCondition: () => true } : query;
    const due = nextDueDosesDetailed(wire, enabled);
    expect(due).toHaveLength(frequency * 5);
    expect(due.every(dose => dose.time < "2027-01-09" && dose.administration.amounts?.[0]?.quantity?.value === 1)).toBe(true);
    expect(calculateTotalUnits({ ...enabled, dosage: wire, durationValue: 10, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: frequency * 5, unit: "tab" });
  }
}

function verifyRoundTrip(locale: "en" | "th", source: string, frequency: number,
  anchor: readonly string[] | undefined, guarded = false) {
  const parsed = parseSig(source, { locale });
  verify(parsed, frequency, anchor, guarded);
  for (const otherLocale of ["en", "th"] as const) {
    const preview = formatSig(parsed.fhir, "long", { locale: otherLocale, realizationMode: "roundtrip" });
    verify(parseSig(preview, { locale: otherLocale }), frequency, anchor, guarded);
  }
}

it.each([
  ["en", "Take 1 tablet with food, three times daily for five days", 3, ["C"]],
  ["en", "Take 1 tablet with meals, four times a day for five days.", 4, ["C"]],
  ["th", "กิน 1 เม็ด พร้อมอาหาร, สามครั้งต่อวัน 5 วัน", 3, ["C"]],
  ["th", "กิน 1 เม็ด พร้อมอาหาร, สี่ครั้งต่อวัน 5 วัน", 4, ["C"]],
  ["en", "Take 1 tablet with food, 3 times daily for 5 days", 3, ["C"]],
  ["en", "Take 1 tablet with food three times daily for 5 days", 3, ["C"]],
  ["en", "Take 1 tablet without food, three times daily for 5 days", 3, undefined],
] as const)("keeps the same Amount, cadence and finite course on %s: %s", (locale, source, frequency, anchor) => {
  verifyRoundTrip(locale, source, frequency, anchor);
});

it.each([
  ["en", "Take 1 tablet with meals, four times a day for five days; hold if dizzy.", 4],
  ["en", "Take 1 tablet with food, three times daily for five days; hold the dose if dizzy.", 3],
  ["th", "กิน 1 เม็ด พร้อมอาหาร, สามครั้งต่อวัน 5 วัน; งดยาถ้าเวียนศีรษะ.", 3],
] as const)("retains the original conditional Hold on the already bounded prescription: %s: %s", (locale, source, frequency) => {
  verifyRoundTrip(locale, source, frequency, ["C"], true);
});

it.each([
  ["en", "Take 1 tablet with food, three times daily for five days. Take 2 tablets at bedtime."],
  ["th", "กิน 1 เม็ด พร้อมอาหาร, สามครั้งต่อวัน 5 วัน. กิน 2 เม็ด ก่อนนอน."],
] as const)("does not move the finite Course to an independently authored prescription: %s: %s", (locale, source) => {
  const result = parseSig(source, { locale });
  expect(result.meta.leftoverText).toBeFalsy();
  for (const original of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhirNext)]) {
    const wire = structuredClone(original);
    const members = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(members.map(m => m.schedule?.recurrence?.anchors)).toEqual([["C"], ["HS"]]);
    expect(members.map(m => m.schedule?.recurrence?.courseLength?.value)).toEqual([5, undefined]);
    const due = nextDueDosesDetailed(wire, query).filter(d => d.time < "2027-01-14");
    expect(due.filter(d => d.administration.amounts?.[0]?.quantity?.value === 1)).toHaveLength(15);
    expect(due.filter(d => d.administration.amounts?.[0]?.quantity?.value === 2)).toHaveLength(10);
    expect(calculateTotalUnits({ ...query, dosage: wire, durationValue: 10, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(35);
  }
});

it("keeps the explicitly measured alternative provisional without choosing either Amount", () => {
  const result = parseSig("Take 1 tablet with food, three times daily for 5 days OR take 2 tablets at bedtime.");
  expect(result.meta.leftoverText).toBeFalsy();
  for (const original of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhirNext)]) {
    const wire = structuredClone(original);
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(rows.map(row => row.schedule?.recurrence?.courseLength?.value)).toEqual([5, undefined]);
    expect(() => nextDueDosesDetailed(wire, query)).toThrow(/choose one branch/i);
    expect(() => calculateTotalUnits({ ...query, dosage: wire })).toThrow(/choose one branch/i);
  }
});

it("does not reinterpret an unqualified independent Avoid as withholding medication", () => {
  const parsed = parseSig("กิน 1 เม็ด พร้อมอาหาร, สามครั้งต่อวัน 5 วัน; งดถ้าเวียนศีรษะ.", { locale: "th" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const original of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const wire = structuredClone(original);
    const [row] = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(row.predicate).toBeUndefined();
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions).toContainEqual(expect.objectContaining({ predicate: expect.objectContaining({ lemma: "avoid" }) }));
    expect(graph?.relations).toContainEqual(expect.objectContaining({
      kind: "if", condition: expect.objectContaining({ coding: expect.objectContaining({ code: "404640003" }) }),
    }));
    expect(calculateTotalUnits({ ...query, dosage: wire })).toMatchObject({ totalUnits: 15 });
  }
});
