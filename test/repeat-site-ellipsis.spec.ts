import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 3, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const lead = "Instill 1 drop in the left eye now, ";
function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const result = parseSig(source, options);
  expect(options).toEqual(initial);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

const left = "1290031003", right = "1290032005", both = "40638003";
const retake = (definesDose: boolean, acceptsAmount: boolean): ParseOptions => ({
  instructionActionMap: { retake: { code: "retry", display: "Retake", semanticClass: "repeat",
    procedural: true, realizer: "relation-duration", acceptsAmount, definesDose } }
});

it.each([
  [lead + "repeat in the right eye every 8 hours", left, right, 1, 12],
  [lead + "then repeat in the right eye every 8 hours", left, right, 1, 12],
  [lead + "repeat every 8 hours in the right eye", left, right, 1, 12],
  [lead + "then repeat every 8 hours into the right eye", left, right, 1, 12],
  [lead + "repeat in both eyes every 8 hours", left, both, 1, 23],
  ["Instill 1 drop in both eyes now, then repeat in the right eye every 8 hours", both, right, 1, 13],
  ["Instill 2 drops in the left eye now, then repeat in the right eye every 8 hours", left, right, 2, 24],
  ["หยอด 1 หยด ที่ตาซ้าย ทันที แล้วทำซ้ำ ที่ตาขวา ทุก 8 ชั่วโมง", left, right, 1, 12],
  ["หยอด 1 หยด ที่ตาซ้าย ทันที แล้วทำซ้ำ ที่ตาทั้งสองข้าง ทุก 8 ชั่วโมง", left, both, 1, 23]
] as const)("shares only the measured head in %s", (source, start, end, amount, total) => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
    const next = stages[1].administrations[0];
    expect(next.amounts?.[0].quantity?.value).toBe(amount);
    expect(next.schedule?.recurrence?.period).toBe(8);
    expect(next.syntax?.instructionGraph?.actions ?? []).toHaveLength(0);
    const events = nextDueDosesDetailed(dosage, query);
    expect(events.map(e => e.time.slice(11, 16))).toEqual(["00:00", "08:00", "16:00"]);
    expect(events.map(e => e.administration.target?.coding?.[0]?.code)).toEqual([start, end, end]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
    if (end === right) {
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).match(/right eye/giu)).toHaveLength(1);
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }).match(/ตาขวา/gu)).toHaveLength(1);
    }
  }
});

it("keeps the explicit provider predicate and the selected administration Site", () => {
  const source = lead + "then retake in the right eye every 8 hours";
  for (const dosage of views(source, retake(true, true))) {
    const second = importCanonicalCourse(dosage).stages[1].administrations[0];
    expect(second.target?.coding?.[0]?.code).toBe(right);
    expect(second.syntax?.instructionGraph?.actions).toHaveLength(1);
  }
  for (const acceptsAmount of [true, false]) {
    for (const dosage of views(source, retake(false, acceptsAmount))) {
      expect(importCanonicalCourse(dosage).stages).toHaveLength(1);
    }
  }
});

it("keeps a dependent elapsed repeat conditional", () => {
  for (const dosage of views("Instill 1 drop in the right eye now, repeat after 8 hours if needed")) {
    const events = nextDueDosesDetailed(dosage, query);
    expect(events.map(e => e.time.slice(11, 16))).toEqual(["00:00"]);
    expect(events[0].administration.target?.coding?.[0]?.code).toBe(right);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
