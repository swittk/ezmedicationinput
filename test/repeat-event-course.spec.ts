import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z", immediate = "2027-01-01T00:00:00+00:00";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const lead = "Take 1 tablet now, ";
function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const result = parseSig(source, options);
  expect(options).toEqual(initial);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: false };

const q6 = "every 6 hours", course = "for 3 days", point = "at bedtime";
const order = [q6 + " " + course + " " + point, q6 + " " + point + " " + course,
  point + " " + q6 + " " + course, point + " " + course + " " + q6];

it.each([
  "repeat the dose", "repeat 2 tablets", "retake 2 tablets", "repeat 2 blood tests"
])("retains the course on %s in either order of cadence and point", head => {
  const options = head.startsWith("retake") ? { instructionActionMap: { retake } } : undefined;
  for (const tail of order) {
    for (const dosage of views(lead + head + " " + tail + " if needed", options)) {
      const { stages } = importCanonicalCourse(dosage);
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const initial = stages[0].administrations[0];
      expect(initial.asNeeded).toBeFalsy();
      expect(initial.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(initial.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      const args = initial.syntax?.instructionGraph?.actions[0].args;
      expect(args).toHaveLength(4);
      expect(args).toContainEqual(expect.objectContaining({ role: "time", text: q6 }));
      expect(args).toContainEqual(expect.objectContaining({ role: "time", text: "bedtime" }));
      expect(args).toContainEqual(expect.objectContaining({ role: "duration", text: course, relation: "for" }));
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      if (head.endsWith("tests")) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
      else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(
        expect.objectContaining({ code: "timing-required" }));
      for (const style of ["long", "short"] as const) {
        const label = formatSig(dosage, style, { locale: "en", realizationMode: "normalized" });
        expect(label.match(/for 3 days/giu)).toHaveLength(1);
        expect(label.match(/every 6 hours/giu)).toHaveLength(1);
        expect(label.match(/bedtime/giu)).toHaveLength(1);
        expect(label.match(/if needed/giu)).toHaveLength(1);
      }
    }
  }
});

it.each(["กินซ้ำ ขนาดยา", "กินซ้ำ 2 รายการ", "กินซ้ำ 2 เม็ด", "retake 2 เม็ด"])(
  "keeps a three-day limit with the Thai Repeat %s", head => {
    for (const guard of ["ถ้าจำเป็น", "PRN"]) {
      const source = "กิน 1 เม็ดทันที, " + head + " ทุก 6 ชั่วโมง เป็นเวลา 3 วัน ก่อนนอน " + guard;
      for (const dosage of views(source, { instructionActionMap: { retake } })) {
        const { stages } = importCanonicalCourse(dosage);
        expect(stages.map(s => s.administrations.length)).toEqual([1]);
        const initial = stages[0].administrations[0];
        expect(initial.asNeeded).toBeFalsy();
        expect(initial.schedule?.recurrence?.courseLength).toBeUndefined();
        if (head.includes("รายการ")) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
        else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(
          expect.objectContaining({ code: "timing-required" }));
        const args = initial.syntax?.instructionGraph?.actions[0].args;
        expect(args).toContainEqual(expect.objectContaining({ role: "duration", text: "เป็นเวลา 3 วัน" }));
        expect(nextDueDoses(dosage, query)).toEqual([immediate]);
        for (const style of ["short", "long"] as const) {
          const label = formatSig(dosage, style, { locale: "th", realizationMode: "normalized" });
          expect(label.match(/3 วัน/gu)).toHaveLength(1);
          expect(label.match(/ทุก 6 ชั่วโมง/gu)).toHaveLength(1);
          expect(label.match(/ก่อนนอน/gu)).toHaveLength(1);
        }
      }
    }
  });

it("retains the course on a separately authorized Repeat administration", () => {
  const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views(lead + "retake 2 tablets " + order[0] + " if needed", options)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([2]);
    const [initial, repeat] = stages[0].administrations;
    expect(initial.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(repeat.schedule?.recurrence?.courseLength?.value).toBe(3);
    expect(repeat.schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(repeat.asNeeded).toBe(true);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(7);
  }
});

it.each(["at 08:00 if needed", "at bedtime PRN"])("binds the time after the course before %s", ending => {
  for (const dosage of views(lead + "repeat 2 tablets every 6 hours for 3 days " + ending)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const initial = stages[0].administrations[0];
    expect(initial.asNeeded).toBeFalsy();
    expect(initial.schedule?.recurrence?.courseLength).toBeUndefined();
    const args = initial.syntax?.instructionGraph?.actions[0].args;
    expect(args).toContainEqual(expect.objectContaining({ role: "time", text: q6 }));
    expect(args).toContainEqual(expect.objectContaining({ role: "time",
      text: ending.includes("08") ? "08:00" : "bedtime" }));
    expect(args).toContainEqual(expect.objectContaining({ role: "duration", text: course }));
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(
      expect.objectContaining({ code: "timing-required" }));
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(en.match(/08:00|bedtime/giu)).toHaveLength(1);
  }
});
