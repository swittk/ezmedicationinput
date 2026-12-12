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
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true };

const options = { instructionActionMap: { retake } };

it.each([
  "every morning sickness PRN", "every morning sickness", "every evening Zorbel PRN",
  "every Monday club PRN", "every morning and evening club PRN",
  "ทุกเช้า Zorbel PRN", "ทุกวันจันทร์ Zorbel PRN"
])("keeps a provider's measured dose open when the position is unresolved in %s", tail => {
  const object = "2 tablets " + tail;
  for (const dosage of views(lead + "retake " + object, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([2]);
    const [first, second] = stages[0].administrations;
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(first.asNeeded).toBeFalsy();
    expect(second.amounts?.[0]?.quantity?.value).toBe(2);
    expect(second.schedule?.recurrence?.anchors).toBeUndefined();
    expect(second.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", text: object }, { role: "amount", quantity: { value: 2, unit: "tab" } }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    for (const locale of ["en", "th"]) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      expect(label).toContain(tail);
      expect(label.match(/sickness|Zorbel|club/giu)).toHaveLength(1);
    }
  }
});

it.each([
  ["every morning at 08:00 for 3 days PRN", 7],
  ["every morning slowly PRN", 9],
  ["every morning and evening PRN", 17]
] as const)("retains the provider's independent schedule for %s", (tail, total) => {
  for (const dosage of views(lead + "retake 2 tablets " + tail, options)) {
    const [first, repeat] = importCanonicalCourse(dosage).stages[0].administrations;
    expect(first.asNeeded).toBeFalsy();
    expect(repeat.asNeeded).toBe(true);
    expect(repeat.amounts?.[0]?.quantity?.value).toBe(2);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
  }
});
