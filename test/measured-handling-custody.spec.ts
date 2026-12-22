import { expect, it } from "vitest";
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const window = { from, orderedAt: from, timeZone: "UTC", limit: 4,
  frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } },
};
function forms(parsed: ReturnType<typeof parseSig>) {
  const r6 = structuredClone(parsed.fhirNext);
  return [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir), r6,
    structuredClone(toFhirR5Dosages(r6))];
}

it.each([
  ["en", "Take 1 tablet orally once daily; then swallow whole. Do not chew. Eat food; Take 2 mL orally at 8:00 pm for 2 days."],
  ["th", "รับประทานครั้งละ 1 เม็ด วันละครั้ง จากนั้นกลืนทั้งเม็ด. ห้ามเคี้ยว. รับประทานอาหาร; รับประทานครั้งละ 2 มิลลิลิตร เวลา 20:00 เป็นเวลา 2 วัน."],
] as const)("keeps handling advice and its authored Then at the first real dose (%s)", (locale, source) => {
  function verify(wire: ReturnType<typeof forms>[number]) {
    const administrators = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(administrators.map(member => member.amounts?.map(a => [a.quantity.value, a.quantity.unit])))
      .toEqual([[[1, "tab"]], [[2, "mL"]]]);
    const first = administrators[0].syntax?.instructionGraph;
    expect(first?.actions.map(action => [action.predicate.lemma, action.polarity])).toEqual([
      ["swallow", undefined], ["chew", AdvicePolarity.Negate]
    ]);
    expect(first?.actions[0].args).toEqual([expect.objectContaining({
      role: AdviceArgumentRole.Manner, conceptId: "whole"
    })]);
    const then = first?.relations?.find(edge => edge.kind === AdviceRelation.Then && edge.administrationSource);
    expect(then?.toActionIndex).toBe(0);
    expect(then?.implicit).toBeFalsy();
    expect(administrators[1].syntax?.instructionGraph?.actions.map(action => [action.predicate.lemma, action.polarity]))
      .toEqual([["eat-food", undefined]]);
    expect(nextDueDosesDetailed(wire, window).map(event => [
      event.time.slice(11, 16), event.administration.amounts?.[0].quantity.value,
      event.administration.amounts?.[0].quantity.unit,
    ])).toEqual([["08:00", 1, "tab"], ["20:00", 2, "mL"], ["08:00", 1, "tab"], ["20:00", 2, "mL"]]);
  }
  const initial = parseSig(source, { locale });
  expect(initial.meta.leftoverText).toBeFalsy();
  for (const wire of forms(initial)) {
    verify(wire);
    for (const target of ["en", "th"] as const) {
      const generated = formatSig(wire, "long", { locale: target, realizationMode: "normalized" });
      const reparsed = parseSig(generated, { locale: target });
      expect(reparsed.meta.leftoverText).toBeFalsy();
      verify(reparsed.meta.canonical.course!);
    }
  }
});
