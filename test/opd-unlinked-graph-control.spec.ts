import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceRelation, buildInstructionGraphExtension, formatSig, importCanonicalCourse,
  parseInstructionActions, toDosageDetails, toFhirR5Dosages, type FhirDosage
} from "../src/index";

it("keeps a guarded graph action independent when its primary binding is absent", () => {
  const frame = parseInstructionActions("Swallow 1 tablet")[0];
  const condition = "if able to swallow";
  const source = "Swallow 1 tablet " + condition;
  const row: FhirDosage = {
    method: { text: "Swallow" }, doseAndRate: [{ doseQuantity: { value: 2, unit: "tab" } }],
    extension: [buildInstructionGraphExtension({
      sourceText: source, sourceLocale: "en", primaryAdministrationSpan: frame.span, actions: [frame],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: condition,
        span: { start: frame.span.end + 1, end: source.length } }]
    })!]
  };
  const original = structuredClone(row);
  const r6 = toDosageDetails([row]);
  for (const input of [row, r6, JSON.parse(JSON.stringify(toFhirR5Dosages(r6)))]) {
    const before = structuredClone(input);
    const current = importCanonicalCourse(input).stages[0].administrations[0];
    const graph = current.syntax?.instructionGraph;
    expect(graph?.primaryOwnership).toBeUndefined();
    expect(current.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(graph?.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity)
      .toMatchObject({ value: 1, unit: "tab" });
    expect(graph?.relations).toContainEqual(expect.objectContaining({
      kind: AdviceRelation.If, toActionIndex: 0, text: condition
    }));
    const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(english.match(/swallow 2 tablets/giu)).toHaveLength(1);
    expect(english.match(/swallow 1 tablet if able to swallow/giu)).toHaveLength(1);
    expect(input).toStrictEqual(before);
  }
  expect(row).toStrictEqual(original);
});
