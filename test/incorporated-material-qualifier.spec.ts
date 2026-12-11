import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src/index";
import { AdviceArgumentRole, AdvicePolarity, type ParseOptions } from "../src/types";

const vocabulary: ParseOptions = {
  locale: "th",
  instructionConceptMap: {
    water: { role: AdviceArgumentRole.Material, display: "water", code: "water-local", i18n: { th: "น้ำ" } },
    น้ำ: { role: AdviceArgumentRole.Material, display: "water", code: "น้ำ-local" },
    diluent: { role: AdviceArgumentRole.Material, display: "diluent", code: "diluent-local" },
    solution: { role: AdviceArgumentRole.Material, display: "solution", code: "sol-local" }
  }
};

function inputs(source: string) {
  const result = parseSig(source, vocabulary);
  return [result.meta.canonical.course!, result.fhir, result.fhirNext].map(wire => {
    const input = JSON.parse(JSON.stringify(wire));
    const actions = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations)
      .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
    return { input, actions };
  });
}

it.each([
  ["ล้างด้วยน้ำอุ่น", "Rinse with warm water."],
  ["ห้ามล้างด้วยน้ำอุ่น", "Do not rinse with warm water."]
])("keeps the declared modified medium on the Rinse head in %s", (source, en) => {
  for (const { input, actions } of inputs(source)) {
    expect(actions.map(a => a.predicate.lemma)).toEqual(["rinse"]);
    const negative = source.startsWith("ห้าม");
    expect(actions[0].polarity === AdvicePolarity.Negate).toBe(negative);
    expect(actions[0].args).toMatchObject([{
      role: AdviceArgumentRole.Material, conceptId: "น้ำ-local", text: "น้ำอุ่น", relation: "with"
    }]);
    const span = actions[0].args[0].span!;
    expect(source.slice(span.start, span.end)).toBe("น้ำอุ่น");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(source + ".");
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
  }
});

it("preserves a separately directed warming operation after a rinse", () => {
  for (const { actions } of inputs("ล้างด้วยน้ำ; อุ่นน้ำ")) {
    expect(actions.map(a => a.predicate.lemma)).toEqual(["rinse", "warm"]);
    expect(actions[0].args[0]).toMatchObject({ conceptId: "น้ำ-local", text: "น้ำ", relation: "with" });
    expect(actions[1].sourceText).toBe("อุ่นน้ำ");
  }
});
