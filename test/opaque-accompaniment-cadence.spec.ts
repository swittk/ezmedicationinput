import { expect, it } from "vitest";
import { AdviceArgumentRole, fromFhir, importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";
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

it.each([
  { relation: "with", noun: "gauze or cotton", count: "two times daily", frequency: 2 },
  { relation: "with", noun: "cotton or gauze", count: "three times a day", frequency: 3 },
  { relation: "with", noun: "gauze and cotton balls", count: "two times daily", frequency: 2 },
  { relation: "without", noun: "gauze or cotton", count: "two times daily", frequency: 2 },
  { relation: "with", noun: "gauze or cotton or wool", count: "two times per day", frequency: 2 }
])("keeps the recurrence after a coordinated Object in $relation $noun $count", ({ relation, noun, count, frequency }) => {
  const text = "Apply to the wound " + relation + " " + noun + " " + count + ".";
  const parsed = parseSig(text, { locale: "en" });
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const course = importCanonicalCourse(input);
    const projected = projectCanonicalCourse(course);
    for (const dose of [projected.fhir[0], projected.fhirNext.step![0].component[0]]) {
      expect(dose.timing?.repeat).toMatchObject({ frequency, period: 1, periodUnit: "d" });
      expect(dose.additionalInstruction?.[0].text).toBe("Apply " + relation + " " + noun);
    }
  }
});

it("keeps a registered term in the second coordinated position even when it ends with a count", () => {
  const result = parseSig("Apply to the wound with gauze or cotton once daily.", {
    locale: "en",
    instructionConceptMap: {
      "cotton once": { role: AdviceArgumentRole.Material, code: "wrap", display: "Cotton Once" }
    }
  });
  expect(result.fhir[0].additionalInstruction?.[0].text).toBe("Apply with gauze or cotton once");
  expect(result.fhir[0].timing?.repeat?.frequency).toBe(1);
});

it.each([["daily", "d"], ["weekly", "wk"], ["monthly", "mo"]] as const)(
  "retains the explicit count when the independent adverb %s cannot supply it",
  (adverb, periodUnit) => {
    const result = parseSig(`Apply to the wound with gauze twice ${adverb}.`, {
      locale: "en",
      instructionConceptMap: {
        gauze: { role: AdviceArgumentRole.Material, code: "base", display: "Gauze" },
        "gauze twice": { role: AdviceArgumentRole.Material, code: "wrap", display: "Gauze Twice" }
      }
    });
    const dose = result.fhir[0];
    expect(dose.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit });
    const graph = parseInstructionGraphExtension(dose.additionalInstruction?.[0].extension)!;
    expect(graph.actions[0].args[0]).toMatchObject({ conceptId: "base", text: "gauze" });
    expect(result.meta.leftoverText).toBeUndefined();
  }
);
