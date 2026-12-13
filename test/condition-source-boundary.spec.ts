import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

const instruction = "If itching, rinse the mouth with water; then apply 2 mL to the wound twice daily.";

it("keeps the condition on the procedure before an independently scheduled action", () => {
  const parsed = parseSig(instruction, { locale: "en" });
  const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
  expect(graph.actions[0].predicate.semanticClass).toBe("cleanse");
  expect(graph.actions[0].args).toEqual(expect.arrayContaining([
    expect.objectContaining({ role: "site", normalized: "mouth" }),
    expect.objectContaining({ role: "substance", normalized: "water" })
  ]));
  expect(graph.relations).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: "if", toActionIndex: 0 })
  ]));
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const administrations = [] as ReturnType<typeof importCanonicalCourse>["stages"][number]["administrations"][number][];
    for (const stage of importCanonicalCourse(input).stages)
      for (const administration of stage.administrations) administrations.push(administration);
    expect(administrations).toHaveLength(1);
    expect(administrations[0].amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(administrations[0].predicate).toBeUndefined();
  }
  expect(parsed.longText).toMatch(/Apply 2 mL twice daily to the wound/i);
});
