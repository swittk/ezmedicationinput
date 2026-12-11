import { expect, it } from "vitest";
import { getMedicationInstructionAction } from "../src/instruction-action-terminology";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { FhirPeriodUnit } from "../src/types";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", eventClock: { HS: "22:00" },
  durationValue: 7, durationUnit: FhirPeriodUnit.Day, limit: 14 };

function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)];
}

it.each([
  { source: "Hold 1 tablet on Monday. Take 2 tablets daily.", dose: 2, skip: 0 },
  { source: "Hold 1 tablet on Monday, take 2 tablets daily.", dose: 2, skip: 0 },
  { source: "Hold 2 tablets on Monday, take 2 tablets daily.", dose: 2, skip: 1 },
  { source: "Withhold 1 tablet on Monday. Take 1 tablet daily.", dose: 1, skip: 1 },
  { source: "Hold 1 tablet Monday and Tuesday. Take 1 tablet daily.", dose: 1, skip: 2 },
  { source: "งดยา 1 เม็ด วันจันทร์. รับประทาน 2 เม็ด ทุกวัน", dose: 2, skip: 0 },
  { source: "งดยา 1 เม็ดวันจันทร์. รับประทาน 1 เม็ด ทุกวัน", dose: 1, skip: 1 }
])("matches the withheld quantity against its following administration in $source", ({ source, dose, skip }) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of views(parsed)) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: dose, unit: "tab" });
    expect(members[0].excludedWeekdays ?? []).toEqual(["mon", "tue"].slice(0, skip));
    expect(members[0].syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { semanticClass: "withhold-administration" } }
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: dose * (7 - skip), unit: "tab" });
    expect(JSON.stringify(input)).toBe(before);
  }
});

it("uses the Clock on the selected withholding Action as advice without scheduling another tablet", () => {
  const parsed = parseSig("Hold 1 tablet at 08:00. Take 2 tablets at 20:00 daily.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of views(parsed)) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { semanticClass: "withhold-administration" }, args: [
        { role: "object", text: "1 tablet" }, { role: "time", text: "08:00" }
      ] }
    ]);
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
      "2027-01-04T20:00:00+00:00", "2027-01-05T20:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 14, unit: "tab" });
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("งดการให้ยา");
  }
});

it.each(["Hold 1 tablet on Monday. At bedtime.", "งดยา 1 เม็ด วันจันทร์. At bedtime."])(
  "keeps a withheld quantity unavailable to a detached time in %s", source => {
    for (const input of views(parseSig(source))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts ?? []).toEqual([]);
      expect(member.syntax?.instructionGraph?.actions[0].predicate.semanticClass).toBe("withhold-administration");
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: input }))
        .toThrowError(expect.objectContaining({ code: "missing-dose" }));
    }
  }
);

it.each(["Hold 1 tablet Monday. Take 1 tablet daily.", "Take 1 tablet daily. Hold 1 tablet Monday."])(
  "closes an unmarked weekday on its own withholding head in %s", source => {
    const hold = { ...getMedicationInstructionAction("hold")!, i18n: { en: "pause", th: "พักยา" } };
    const configured = { instructionActionMap: { hold } };
    const before = JSON.stringify(configured);
    for (const options of [undefined, configured]) {
      const parsed = parseSig(source, options);
      expect(parsed.meta.leftoverText).toBeFalsy();
      for (const input of views(parsed)) {
        const members = importCanonicalCourse(input).stages[0].administrations;
        expect(members).toHaveLength(1);
        expect(members[0].excludedWeekdays).toEqual(["mon"]);
        expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 6, unit: "tab" });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en.toLowerCase()).toContain(options ? "pause" : "hold");
      }
    }
    expect(JSON.stringify(configured)).toBe(before);
  }
);

it("keeps a weekday alternative as advice without excluding both days", () => {
  const parsed = parseSig("Hold 1 tablet Monday or Tuesday. Take 1 tablet daily.");
  for (const input of views(parsed)) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].excludedWeekdays).toBeUndefined();
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(en).toContain("Monday or Tuesday");
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 7, unit: "tab" });
  }
});
