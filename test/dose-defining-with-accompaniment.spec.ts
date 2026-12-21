import { expect, it } from "vitest";
import { AdviceArgumentRole, AdviceRelation, getMedicationInstructionAction, importCanonicalCourse,
  parseSig, projectCanonicalCourse, type ParseOptions } from "../src";

const clinic: ParseOptions = {
  instructionActionMap: { rill: { ...getMedicationInstructionAction("gargle")!, code: "clinic-rill",
    aliases: ["rill"], display: "Rill" } },
  instructionConceptMap: { "clinic solution": { role: AdviceArgumentRole.Substance,
    code: "clinic-solution", display: "clinic solution" } }
};

function readings(source: string, options?: ParseOptions) {
  const parsed = parseSig(source, options);
  const copy = (value: unknown) => JSON.parse(JSON.stringify(value));
  const canonical = copy(parsed.meta.canonical.course);
  return [canonical, copy(parsed.fhir), copy(parsed.fhirNext),
    copy(projectCanonicalCourse(importCanonicalCourse(copy(parsed.fhirNext))).fhir)];
}

it.each([
  { source: "Gargle with 15 mL water at 08:00", lemma: "gargle", medium: "water", clocks: ["08:00:00"] },
  { source: "กลั้วคอด้วยน้ำ 15 มล. เวลา 08:00", lemma: "gargle", medium: "water", clocks: ["08:00:00"] },
  { source: "Rill with 15 mL clinic solution at 08:00", lemma: "clinic-rill", medium: "clinic-solution",
    clocks: ["08:00:00"], options: clinic }
])("keeps the administration's measured material and its own clock: $source", ({ source, lemma, medium, clocks, options }) => {
  for (const dosage of readings(source, options)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 15, unit: "mL" });
    expect(row.schedule?.recurrence?.clocks).toEqual(clocks);
    const action = row.syntax?.instructionGraph?.actions.find(candidate => candidate.predicate.lemma === lemma);
    expect(action?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Substance,
      relation: AdviceRelation.With, conceptId: medium, quantity: { value: 15, unit: "mL" } }));
  }
});

it.each([
  "Wash with 15 mL water at 08:00",
  "Gargle without 15 mL water at 08:00",
  "Gargle with syringe at 08:00",
  "Do not gargle with 15 mL water"
])("does not create an executable amount from material, an instrument, or a prohibition: %s", source => {
  for (const dosage of readings(source)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
  }
});

it("keeps a later selected tablet and clock independent of the oral material", () => {
  for (const dosage of readings("Gargle with 15 mL water at 08:00. Take 1 tablet at 20:00.")) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.amounts?.[0].quantity.value, row.amounts?.[0].quantity.unit,
      row.schedule?.recurrence?.clocks])).toEqual([[15, "mL", ["08:00:00"]], [1, "tab", ["20:00:00"]]]);
  }
});
