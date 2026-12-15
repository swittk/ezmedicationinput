import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig, type ParseOptions } from "../src";

it("keeps repeated prepared amounts, provider-coded vehicles and course boundaries independent", () => {
  const phases: string[] = [], amounts: number[] = [], volumes: number[] = [];
  for (let i = 0; i < 8; i++) {
    const amount = i % 2 + 1, volume = 30 * amount;
    amounts.push(amount);
    volumes.push(volume);
    phases.push("dissolve " + amount + (amount === 1 ? " tablet" : " tablets") +
      " in " + volume + " mL water, then drink daily" + (i < 7 ? " for 3 days" : ""));
  }
  const concepts: NonNullable<ParseOptions["instructionConceptMap"]> = {
    water: { code: "provider-water", display: "Water", role: AdviceArgumentRole.Substance }
  };
  const parsed = parseSig(phases.join(", then "), { context: { dosageForm: "effervescent tablet" },
    instructionConceptMap: concepts });
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual(amounts);
    expect(rows.map(row => row.schedule?.recurrence?.frequency)).toEqual(amounts.map(() => 1));
    expect(rows.map(row => row.schedule?.recurrence?.courseLength?.value)).toEqual(amounts.map((_, i) => i < 7 ? 3 : undefined));
    for (let i = 0; i < rows.length; i++) {
      const graph = rows[i].syntax?.instructionGraph, owner = graph?.primaryOwnership?.dose;
      const action = owner && graph?.actions[owner.actionIndex];
      const vehicle = action?.args.find(a => a.role === AdviceArgumentRole.Substance);
      expect(vehicle?.conceptId).toBe("provider-water");
      expect(vehicle?.quantity).toEqual({ value: volumes[i], unit: "mL" });
    }
  }
});
