import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 3, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
function views(source: string, options?: ParseOptions) {
  const parsed = parseSig(source, options);
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)];
}

it.each([
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด โคริล ถ้าอาเจียนมากกว่า 3 ครั้งต่อวัน", "2 เม็ด โคริล"],
  ["1 tablet now, repeat Koryl 2 tablets if vomiting more than 3 times a day", "Koryl 2 tablets"],
  ["1 tablet now, repeat 2 tablets of Koryl if vomiting more than 3 times a day", "2 tablets of Koryl"],
  ["Take 1 tablet now then repeat Koryl 2 tablets if vomiting more than 3 times a day", "Koryl 2 tablets"],
  ["Take 1 tablet now then repeat 2 tablets of Koryl if vomiting more than 3 times a day", "2 tablets of Koryl"],
  ["Take 1 tablet now, repeat 2 tablets of Koryl every 6 hours if needed", "2 tablets of Koryl"],
  ["Take 1 tablet now, repeat Koryl 2 tablets every 6 hours if needed", "Koryl 2 tablets"],
  ["Take 1 tablet now, repeat Koryl 2 tablets", "Koryl 2 tablets"]
])("prevents the same measure from licensing an independent administration in %s", (source, object) => {
  for (const input of views(source)) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const rows = course.stages[0].administrations;
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.amounts).toHaveLength(1);
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.syntax?.instructionGraph?.actions[0].args[0]).toMatchObject({ role: AdviceArgumentRole.Object, text: object });
    expect(row.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("does not draw a schedule out of the caller's condition", () => {
  const condition = "Koryl twice daily";
  const options: ParseOptions = { symptomMap: { [condition]: {
    text: condition, coding: { system: "urn:clinic:condition", code: "whole" },
    i18n: { en: condition, th: "เงื่อนไขเฉพาะ" }
  } } };
  const original = structuredClone(options);
  for (const input of views("Take 1 tablet now, repeat 2 tablets of Koryl if " + condition, options)) {
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("เงื่อนไขเฉพาะ");
    expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
  expect(options).toEqual(original);
});

it("preserves an authored disjunction before the Repeat", () => {
  for (const input of views("Take 1 tablet now or repeat Koryl 2 tablets if vomiting more than 3 times a day")) {
    expect(() => calculateTotalUnits({ dosage: input, ...query }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});
