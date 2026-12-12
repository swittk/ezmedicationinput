import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const start = "2027-01-01T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 3, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
const now = "Take 1 tablet now, repeat 2 tablets ";
const observed = "if vomiting more than 3 times a day";
const phrase = "Koryl every 6 hours";
const options: ParseOptions = { symptomMap: { [phrase]: { text: phrase,
  coding: { system: "urn:clinic:condition", code: "whole" }, i18n: { en: phrase, th: "เงื่อนไขเฉพาะ" } } } };
function views(source: string, provider?: ParseOptions) {
  const parsed = parseSig(source, provider);
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)];
}

it.each([
  [now + observed + " or wash hands", "if", "wash"],
  [now + "if needed or wash hands", "if", "wash"],
  [now + "if pain persists or wash hands", "if", "wash"],
  [now + "when dizzy or wash face", "when", "wash"],
  [now + "if Koryl or call the clinic", "if", "call"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ดถ้าจำเป็น หรือล้างมือ", "if", "wash"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ดถ้าอาเจียนมากกว่า 3 ครั้งต่อวัน หรือล้างมือ", "if", "wash"]
])("keeps the immediate tablet outside the local procedure choice in %s", (source, relation, other) => {
  for (const input of views(source)) {
    const before = JSON.stringify(input);
    const c = importCanonicalCourse(input);
    expect(c.stages).toHaveLength(1);
    expect(c.stages[0].administrations).toHaveLength(1);
    const row = c.stages[0].administrations[0], graph = row.syntax?.instructionGraph;
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.target).toBeUndefined();
    expect(row.asNeeded).not.toBe(true);
    expect(row.unresolvedFollowUpDose).toBe(true);
    expect(graph?.actions.map(a => a.predicate.lemma)).toEqual(["repeat", other]);
    expect(graph?.actions[0].args).toMatchObject([{ role: "amount", quantity: { value: 2, unit: "tab" } }]);
    expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: relation, toActionIndex: 0 }));
    expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({ coordination: "disjunction",
      actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } }));
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).split(" หรือ ")).toHaveLength(2);
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(JSON.stringify(input)).toBe(before);
  }
});

it("preserves a complete configured predicate containing a cadence", () => {
  const original = structuredClone(options);
  for (const input of views(now + "if " + phrase + " or wash hands", options)) {
    const row = importCanonicalCourse(input).stages[0].administrations[0], graph = row.syntax?.instructionGraph;
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({ toActionIndex: 0,
      condition: { text: phrase, coding: { code: "whole" } } });
    expect(graph?.actions[0].args).toHaveLength(1);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("เงื่อนไขเฉพาะ");
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
  }
  expect(options).toEqual(original);
});

it.each([observed, "if needed", "if dizzy"])("preserves a measured medication alternative after %s", guard => {
  for (const input of views(now + guard + " or take 3 tablets at bedtime")) {
    const c = importCanonicalCourse(input);
    expect(c.stages[0].administrations.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 3]);
    expect(c.stages[0].administrations[0].asNeeded).not.toBe(true);
    expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});

it.each(["if needed", "if dizzy"])("never adds a bedtime alternative to an omitted-verb dose after %s", guard => {
  const source = "1 tablet now, repeat 2 tablets " + guard + " or take 3 tablets at bedtime";
  for (const input of views(source)) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(" or ");
    expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    expect(() => calculateTotalUnits({ ...query, dosage: input }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});
