import { AdviceArgumentRole, formatSig, importCanonicalCourse, parseSig, type ParseOptions } from "../src";
import { expect, it } from "vitest";

const clinic: ParseOptions = { instructionConceptMap: {
  nerava: { role: AdviceArgumentRole.Material, code: "clinic-product", display: "Nerava" },
  "a glass of water": { role: AdviceArgumentRole.Substance, code: "clinic-medium", display: "a glass of water" }
} };

function readings(source: string, options = clinic) {
  const parsed = parseSig(source, options);
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
}

it.each([
  ["Take 1 tablet nerava with water for 7 days", "with", "water"],
  ["Take 1 tablet nerava without water for 7 days", "without", "water"],
  ["Take 1 tablet nerava with a glass of water for 7 days", "with", "clinic-medium"],
  ["Take nerava 1 tablet with water for 7 days", "with", "water"]
])("keeps both the measured product and its selected companion and course: %s", (source, relation, companion) => {
  for (const reading of readings(source)) {
    const rows = importCanonicalCourse(reading).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    const course = row.schedule?.recurrence?.courseLength;
    expect(course?.value).toBe(7);
    expect(course?.code ?? course?.unit).toBe("d");
    const args = row.syntax?.instructionGraph?.actions?.flatMap(action => action.args);
    expect(args).toContainEqual(expect.objectContaining({ quantity: expect.objectContaining({ value: 1 }),
      coding: expect.objectContaining({ code: "clinic-product" }) }));
    expect(args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Substance, relation,
      conceptId: companion }));
    expect(formatSig(reading, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/7 days/i);
  }
});

it("does not move the companion or the bedtime across two measured administrations", () => {
  for (const reading of readings("Take 1 tablet nerava with water. Take 2 tablets at bedtime")) {
    const rows = importCanonicalCourse(reading).stages.flatMap(s => s.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([1,2]);
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([undefined, ["HS"]]);
    expect(rows[0].syntax?.instructionGraph?.actions?.flatMap(a => a.args)).toContainEqual(expect.objectContaining({ relation: "with", conceptId: "water" }));
    expect(rows[1].syntax?.instructionGraph?.actions?.flatMap(a => a.args) ?? []).not.toContainEqual(expect.objectContaining({ relation: "with" }));
  }
});

it("does not turn a signed prohibition into a dose", () => {
  for (const reading of readings("Do not take 1 tablet nerava with water")) {
    const rows = importCanonicalCourse(reading).stages.flatMap(s => s.administrations);
    expect(rows.every(row => !row.amounts?.length)).toBe(true);
    expect(formatSig(reading, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/do not take 1 tablet nerava with water/i);
  }
});
