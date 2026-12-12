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

const morning = "take 1 tablet every morning";
const daily = lead + "repeat 2 tablets daily";
const pending = expect.objectContaining({ code: "timing-required" });

it.each([
  daily + ". If needed, then " + morning,
  daily + "; if needed then " + morning,
  daily + ". If dizzy, then " + morning,
  lead + "take 2 tablets daily. If needed, then " + morning,
  lead + "retake 2 tablets daily. If needed, then " + morning,
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละครั้ง. ถ้าจำเป็น แล้วกิน 1 เม็ด ทุกเช้า"
])("keeps the daily dose before the next sentence's conditional in %s", source => {
  const options = source.includes("retake")
    ? { instructionActionMap: { retake: { ...retake, definesDose: true } } } : undefined;
  for (const dosage of views(source, options)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([3]);
    const rows = stages[0].administrations;
    expect(rows.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2, 1]);
    expect(rows.map(m => !!m.asNeeded)).toEqual([false, false, true]);
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(rows[0].schedule?.recurrence?.frequency).toBeUndefined();
    expect(rows[1].schedule?.recurrence?.frequency).toBe(1);
    expect(rows[2].schedule?.recurrence?.anchors).toEqual(["MORN"]);
    expect(nextDueDoses(dosage, query).map(d => d.slice(11, 16))).toEqual(["00:00", "08:00", "09:00", "08:00", "09:00", "08:00"]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(13);
    const locale = source.charCodeAt(0) > 127 ? "th" : "en";
    for (const style of ["short", "long"] as const) {
      const label = formatSig(dosage, style, { locale, realizationMode: "normalized" });
      expect(label.match(locale === "th" ? /2 เม็ด/gu : /2 tab/giu)).toHaveLength(1);
    }
  }
});

it.each(["repeat the dose", "retake 2 tablets", "repeat 2 blood tests"])(
  "keeps the recurrence of %s distinct from the optional daily event", head => {
    const options = head.startsWith("retake") ? { instructionActionMap: { retake } } : undefined;
    for (const dosage of views(lead + head + " daily. If needed, then " + morning, options)) {
      const { stages } = importCanonicalCourse(dosage);
      expect(stages.map(s => s.administrations.length)).toEqual([2]);
      const [first, last] = stages[0].administrations;
      expect(first.schedule?.recurrence?.frequency).toBeUndefined();
      expect(first.asNeeded).toBeFalsy();
      expect(first.syntax?.instructionGraph?.actions[0].args).toContainEqual(
        expect.objectContaining({ role: "time", text: "daily" }));
      expect(last.asNeeded).toBe(true);
      expect(last.schedule?.recurrence?.anchors).toEqual(["MORN"]);
      expect(nextDueDoses(dosage, query).map(d => d.slice(11, 16))).toEqual(["00:00", "08:00", "08:00", "08:00", "08:00", "08:00"]);
      if (head.endsWith("tests")) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(5);
      else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(pending);
    }
  });

it.each(["daily at bedtime", "at bedtime daily", "every 6 hours after 30 minutes", "after 30 minutes every 6 hours"])(
  "keeps both selected times on the referenced dose in %s", tail => {
    for (const dosage of views(lead + "repeat the dose " + tail)) {
      const first = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(first.schedule?.recurrence?.frequency).toBeUndefined();
      const args = first.syntax?.instructionGraph?.actions[0].args;
      expect(args).toHaveLength(3);
      expect(args?.[0]).toMatchObject({ role: "object", conceptId: "medication-dose" });
      expect(args).toContainEqual(expect.objectContaining({ role: "time", text: tail.includes("bedtime") ? "daily" : "every 6 hours" }));
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain(tail.includes("bedtime") ? "once daily at bedtime" : "after 30 minutes every 6 hours");
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(pending);
    }
  });

it("does not attach an in-sentence postfix guard to the next measured stage", () => {
  for (const dosage of views(daily + " if needed then " + morning)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
    const first = stages[0].administrations[0];
    expect(first.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
    expect(stages[1].administrations[0].asNeeded).toBeFalsy();
    expect(() => nextDueDoses(dosage, query)).toThrowError(pending);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(pending);
  }
});

it("keeps a selected medication reference when a plan explicitly advances", () => {
  for (const dosage of views(lead + "repeat the dose daily then " + morning)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
    expect(stages[0].administrations[0].syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", conceptId: "medication-dose" }, { role: "time", text: "daily" }
    ]);
    expect(() => nextDueDoses(dosage, query)).toThrowError(pending);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(pending);
  }
});
