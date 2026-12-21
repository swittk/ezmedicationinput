import { expect, it } from "vitest";
import { AdviceArgumentRole, fromFhir, importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";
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

function projections(text: string, options?: Parameters<typeof parseSig>[1]) {
  const parsed = parseSig(text, options);
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)].map(v => projectCanonicalCourse(importCanonicalCourse(v)).fhir);
}

it.each([
  ["ทาที่แผลด้วยผ้าก๊อซหรือสำลี วันละ 2 ครั้ง", "Apply with ผ้าก๊อซหรือสำลี", 2, 1],
  ["Apply to the wound without gauze or cotton every 3 days.", "Apply without gauze or cotton", undefined, 3]
] as const)("keeps the site and local Object with their distinct cadence: %s", (text, object, frequency, period) => {
  for (const [dose] of projections(text)) {
    expect(dose.method?.text).toBe("Apply");
    expect(dose.site?.text).toBe("wound");
    expect(dose.additionalInstruction?.[0].text).toBe(object);
    expect(dose.timing?.repeat).toMatchObject({ period, periodUnit: "d" });
    expect(dose.timing?.repeat?.frequency).toBe(frequency);
  }
});

it.each([["once", 1, "cotton once"], ["twice", 2, "cotton"], ["three times", 3, "cotton"]] as const)(
  "preserves a whole registered companion unless it erases the genuine %s count", (count, frequency, selected) => {
    const options = { instructionConceptMap: {
      cotton: { role: AdviceArgumentRole.Material, code: "base", display: "Cotton" },
      ["cotton " + count]: { role: AdviceArgumentRole.Material, code: "wrap", display: "Cotton " + count }
    } };
    for (const [dose] of projections("Apply to the wound with gauze or cotton " + count + " daily.", options)) {
      expect(dose.additionalInstruction?.[0].text).toBe("Apply with gauze or " + selected);
      expect(dose.timing?.repeat).toMatchObject({ frequency, period: 1, periodUnit: "d" });
    }
  }
);

it.each(["Do not apply to the wound with gauze or cotton twice daily.",
  "อย่าทาที่แผลด้วยผ้าก๊อซหรือสำลี วันละ 2 ครั้ง"])("does not turn a prohibition into a scheduled application: %s", text => {
  for (const [dose] of projections(text)) {
    expect(dose.additionalInstruction?.[0].text).toBeTruthy();
    expect(dose.timing?.repeat).toBeUndefined();
    expect(dose.method).toBeUndefined();
  }
});

it("does not move the next explicit tablet amount and cadence onto the application", () => {
  for (const rows of projections("Apply to the wound with gauze or cotton, then take 2 tablets twice daily.")) {
    const take = rows.find(d => d.method?.text === "Take");
    expect(take?.doseAndRate?.[0].doseQuantity?.value).toBe(2);
    expect(take?.timing?.repeat?.frequency).toBe(2);
    expect(take?.site).toBeUndefined();
    for (const dose of rows) if (dose !== take) expect(dose.doseAndRate?.[0]?.doseQuantity).toBeUndefined();
  }
});
