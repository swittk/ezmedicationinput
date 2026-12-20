import { expect, it } from "vitest";
import { AdviceArgumentRole, formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const clinic: ParseOptions = { instructionConceptMap: {
  nerava: { role: AdviceArgumentRole.Material, code: "clinic-product", display: "Nerava" },
  "a glass of water": { role: AdviceArgumentRole.Substance, code: "clinic-glass", display: "a glass of water" },
  "blue solution": { role: AdviceArgumentRole.Substance, code: "clinic-blue", display: "blue solution" }
} };

function readings(source: string) {
  const result = parseSig(source, clinic);
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]
    .map(value => JSON.parse(JSON.stringify(value)));
}

it.each([
  ["Take 1 tablet nerava in a glass of water for 7 days", 1, "tab", "clinic-glass", 7],
  ["Take nerava 1 tablet in a glass of water for 7 days", 1, "tab", "clinic-glass", 7],
  ["Take 1 capsule nerava in blue solution for 3 days", 1, "cap", "clinic-blue", 3],
  ["Take 2 tablets in a glass of water for 7 days", 2, "tab", "clinic-glass", 7],
] as const)("keeps the governed nominal distinct from anatomical target and dose: %s", (source, dose, unit, medium, days) => {
  for (const reading of readings(source)) {
    const rows = importCanonicalCourse(reading).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].target).toBeUndefined();
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: dose, unit });
    expect(rows[0].schedule?.recurrence?.courseLength?.value).toBe(days);
    const args = rows[0].syntax?.instructionGraph?.actions.flatMap(a => a.args);
    expect(args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Substance, relation: "in", conceptId: medium }));
    const wording = formatSig(reading, "long", { locale: "en", realizationMode: "normalized" });
    expect(wording).toContain(medium === "clinic-glass" ? "in a glass of water" : "in blue solution");
    expect(wording).not.toMatch(/at the glass|at the blue solution/i);
  }
});

it.each([[". Take", false], [" or take", true]] as const)("does not move a governed medium across %s", (marker, choice) => {
  for (const reading of readings("Take 1 tablet nerava in a glass of water for 7 days" + marker + " 2 tablets at bedtime")) {
    const rows = importCanonicalCourse(reading).stages.flatMap(s => s.administrations);
    expect(rows.map(r => r.amounts?.[0].quantity.value)).toEqual([1,2]);
    expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([undefined, ["HS"]]);
    expect(rows[0].syntax?.instructionGraph?.actions.flatMap(a => a.args)).toContainEqual(expect.objectContaining({ relation: "in", conceptId: "clinic-glass" }));
    expect(rows[1].syntax?.instructionGraph?.actions.flatMap(a => a.args) ?? []).not.toContainEqual(expect.objectContaining({ conceptId: "clinic-glass" }));
    expect(Boolean(rows[0].choice && rows[1].choice && rows[0].choice.branchId !== rows[1].choice.branchId)).toBe(choice);
  }
});

it("keeps registered anatomy and a signed prohibition independent of administration admission", () => {
  for (const reading of readings("Put 1 drop in left eye for 3 days")) {
    const row = importCanonicalCourse(reading).stages[0].administrations[0];
    expect(row.target?.coding?.[0].code).toBe("1290031003");
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
  }
  for (const reading of readings("Do not take 1 tablet nerava in a glass of water")) {
    const rows = importCanonicalCourse(reading).stages.flatMap(s => s.administrations);
    expect(rows.flatMap(row => row.amounts ?? [])).toHaveLength(0);
    expect(formatSig(reading, "long", {locale:"en", realizationMode:"normalized"})).toMatch(/do not take/i);
  }
});
