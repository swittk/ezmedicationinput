import { expect, it } from "vitest";
import { AdviceArgumentRole, fromFhir, parseSig } from "../src";
import { parseInstructionGraphExtension } from "../src/instruction-graph-fhir";

it.each([
  { relation: "with", noun: "gauze", count: "two times daily", frequency: 2 },
  { relation: "without", noun: "gauze", count: "once daily", frequency: 1 },
  { relation: "with", noun: "clean sterile gauze", count: "once daily", frequency: 1 }
])("keeps $count outside the Object in $relation $noun", ({ relation, noun, count, frequency }) => {
  const text = "Apply to the wound " + relation + " " + noun + " " + count + ".";
  const parsed = parseSig(text, { locale: "en" });
  const imported = fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)), { locale: "en" });
  for (const dose of [parsed.fhir[0], imported.fhir[0]]) {
    expect(dose.timing?.repeat).toMatchObject({ frequency, period: 1, periodUnit: "d" });
    const graph = parseInstructionGraphExtension(dose.additionalInstruction?.[0].extension)!;
    const object = graph.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Object);
    expect(object).toMatchObject({ text: noun, relation });
  }
});

it("preserves an explicitly registered longer accompaniment ending in a count word", () => {
  const parsed = parseSig("Apply to the wound with gauze once daily as needed.", {
    locale: "en",
    instructionConceptMap: {
      gauze: { role: AdviceArgumentRole.Material, code: "base", display: "Gauze" },
      "gauze once": { role: AdviceArgumentRole.Material, code: "wrap", display: "Gauze Once" }
    }
  });
  const dose = parsed.fhir[0];
  const graph = parseInstructionGraphExtension(dose.additionalInstruction?.[0].extension)!;
  expect(graph.actions[0].args[0]).toMatchObject({
    role: AdviceArgumentRole.Material, conceptId: "wrap", text: "gauze once"
  });
  expect(dose.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
});
