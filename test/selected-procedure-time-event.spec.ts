import { expect, it } from "vitest";
import { AdviceArgumentRole, AdviceRelation, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages } from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const from = "2027-01-04T00:00:00Z";
function wires(result: ReturnType<typeof parseSig>) {
  return [fresh(result.meta.canonical.course!), fresh(result.fhir), fresh(result.fhirNext),
    fresh(toFhirR5Dosages(fresh(result.fhirNext)))];
}

it.each([
  ["en", "Shake the bottle well before each use.", AdviceRelation.Before, "each-use", "thoroughly"],
  ["th", "เขย่าเบาๆหลังการใช้แต่ละครั้ง.", AdviceRelation.After, "each-use", "gently"],
  ["en", "Shake bottle before each dose.", AdviceRelation.Before, "each-dose", undefined],
  ["en", "Shake bottle before noon.", AdviceRelation.Before, "noon", undefined],
] as const)("keeps the actual %s procedural Time with no medication timing: %s", (locale, source, relation, conceptId, manner) => {
  const result = parseSig(source, { locale });
  expect(result.meta.leftoverText).toBeFalsy();
  function check(x: ReturnType<typeof wires>[number]) {
    const members = importCanonicalCourse(x).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const member = members[0];
    const actions = member.syntax?.instructionGraph?.actions;
    expect(actions?.map(a => a.predicate.lemma)).toEqual(["shake"]);
    expect(actions?.[0].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Time, conceptId, relation }));
    if (manner) expect(actions?.[0].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Manner, conceptId: manner }));
    expect(member.amounts?.length ?? 0).toBe(0);
    expect(member.schedule?.recurrence).toBeUndefined();
    expect(nextDueDoses(x, { from, orderedAt: from, timeZone: "UTC", limit: 4 })).toEqual([]);
  }
  for (const wire of wires(result)) {
    check(wire);
    for (const lang of ["en", "th"] as const) {
      const normalized = formatSig(wire, "long", { locale: lang, realizationMode: "normalized" });
      const cold = parseSig(normalized, { locale: lang });
      expect(cold.meta.leftoverText).toBeFalsy();
      for (const original of wires(cold)) check(original);
    }
  }
});
