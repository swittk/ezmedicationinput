import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceRelation, importCanonicalCourse, parseSig, toFhirR5Dosages,
  type ParseOptions
} from "../src";

const en = "Dissolve 1 tablet in 30 mL water, then drink daily for 3 days, then dissolve 2 tablets in 60 mL water, then drink.";
const th = "ละลาย1เม็ดในน้ำ30มล. แล้วดื่มวันละครั้งนาน3วัน จากนั้นละลาย2เม็ดในน้ำ60มล. แล้วดื่ม.";
const options: ParseOptions = { context: { dosageForm: "effervescent tablet" } };
const custom: ParseOptions = {
  ...options,
  instructionActionMap: { sipx: {
    code: "sipx", display: "Sipx", semanticClass: "ingest", procedural: false,
    acceptsAmount: true, definesDose: true,
    administrationMethod: { system: "urn:local", code: "sipx", display: "Sipx" }
  } }
};

it.each([
  [en, options, "Drink", "drink"],
  [th, options, "Drink", "drink"],
  [en.replaceAll("water, then", "water then"), options, "Drink", "drink"],
  [en.replaceAll("drink", "sipx"), custom, "Sipx", "sipx"]
] as const)("keeps the prepared amount and bare recipient on each side of a phase boundary: %s",
  (input, parseOptions, method, consumer) => {
    const parsed = parseSig(input, parseOptions);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const { stages } = importCanonicalCourse(structuredClone(view));
      expect(stages.map(stage => stage.administrations.length)).toEqual([1, 1]);
      const [initial, successor] = stages.map(stage => stage.administrations[0]);
      expect(initial.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", courseLength: { value: 3 } });
      expect(successor.schedule).toBeUndefined();
      for (const [i, administration] of [initial, successor].entries()) {
        expect(administration.method?.text).toBe(method);
        expect(administration.amounts?.[0]?.quantity).toMatchObject({ value: i + 1, unit: "tab" });
        const graph = administration.syntax?.instructionGraph;
        expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["dissolve", consumer]);
        expect(graph?.actions[0].args.find(argument => argument.role === AdviceArgumentRole.Substance)?.quantity)
          .toMatchObject({ value: 30 * (i + 1), unit: "mL" });
        expect(graph?.relations?.map(relation => relation.kind)).toEqual([AdviceRelation.Then]);
      }
    }
  });

it("does not turn a bare action without its own preparation into a second dose", () => {
  const parsed = parseSig("Take 1 tablet daily for 3 days, then drink", options);
  expect(parsed.meta.leftoverText).toContain("then drink");
  const [stage] = parsed.meta.canonical.course!.stages;
  expect(stage.administrations.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1]);
});
