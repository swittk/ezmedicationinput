import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
const lead = "Instill 1 drop into the right eye now, then ";
function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const result = parseSig(source, options);
  expect(options).toEqual(initial);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

const right = "1290032005", left = "1290031003", both = "40638003";

it.each([
  [lead + "repeat 2 drops every 8 hours", right, 5],
  [lead + "repeat 2 drops into the left eye every 8 hours", left, 5],
  [lead + "repeat 2 drops every 8 hours into the left eye", left, 5],
  [lead + "repeat 2 drops in both eyes every 8 hours", both, 9],
  [lead + "repeat 2 drops into each eye every 8 hours", both, 9],
  ["หยอด 1 หยด ตาขวา ทันที แล้วทำซ้ำ 2 หยด ทุก 8 ชั่วโมง", right, 5],
  ["หยอด 1 หยด ตาขวา ทันที แล้วทำซ้ำ 2 หยด ที่ตาซ้าย ทุก 8 ชั่วโมง", left, 5]
] as const)("binds the actual recipient of the second measured stage in %s", (source, code, total) => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
    const first = stages[0].administrations[0], next = stages[1].administrations[0];
    expect(first.target?.coding?.[0]?.code).toBe(right);
    expect(next.target?.coding?.[0]?.code).toBe(code);
    expect(next.amounts?.[0].quantity?.value).toBe(2);
    expect(next.schedule?.recurrence?.period).toBe(8);
    expect(next.syntax?.instructionGraph?.actions ?? []).toHaveLength(0);
    const events = nextDueDosesDetailed(dosage, { ...query, limit: 3 });
    expect(events.map(e => e.time.slice(11, 16))).toEqual(["00:00", "08:00", "16:00"]);
    expect(events.map(e => e.administration.target?.coding?.[0]?.code)).toEqual([right, code, code]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(label.match(/2 drops/giu)).toHaveLength(1);
    if (code === left) {
      expect(label).toContain("left eye");
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain("ตาซ้าย");
    }
  }
});

it.each(["repeat 2 drops every 8 hours", "2 drops PRN"])("requires phase agreement before sharing a site with %s", tail => {
  for (const side of ["left", "right"]) {
    const source = "Instill 1 drop into the right eye and 1 drop into the " + side + " eye now, then " + tail;
    for (const dosage of views(source)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations.length)).toEqual([2, 1]);
      const next = stages[1].administrations[0];
      expect(next.amounts?.[0].quantity?.value).toBe(2);
      expect(next.target?.coding?.[0]?.code).toBe(side === "right" ? right : undefined);
      expect(!!next.asNeeded).toBe(tail.endsWith("PRN"));
      if (tail.endsWith("PRN")) expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(
        expect.objectContaining({ code: "timing-required" }));
    }
  }
});
