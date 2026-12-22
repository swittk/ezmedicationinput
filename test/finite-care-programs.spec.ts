import { expect, it } from "vitest";
import { AdvicePolarity, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

function forms(parsed: ReturnType<typeof parseSig>) {
  const r6 = structuredClone(parsed.fhirNext);
  return [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir), r6,
    structuredClone(toFhirR5Dosages(r6))];
}

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4,
  durationValue: 2, durationUnit: FhirPeriodUnit.Day };

it.each([
  ["en", "Eat food; Take 2 mL orally at 11:00. Eat food; Take 3 mL orally at 14:00."],
  ["th", "รับประทานอาหาร; รับประทานครั้งละ 2 มิลลิลิตร เวลา 11:00. รับประทานอาหาร; รับประทานครั้งละ 3 มิลลิลิตร เวลา 14:00."],
] as const)("keeps each independently measured program and its own finite care instruction (%s)", (locale, source) => {
  function verify(wire: ReturnType<typeof forms>[number]) {
    const administrations = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    const care = administrations.flatMap(member => member.syntax?.instructionGraph?.actions
      .map(action => [action.predicate.lemma, action.polarity, action.args, member.amounts?.[0].quantity.value]) ?? []);
    expect(care).toEqual([["eat-food", undefined, [], 2], ["eat-food", undefined, [], 3]]);
    expect(nextDueDosesDetailed(wire, query).map(due =>
      [due.time.slice(11, 16), due.administration.amounts?.[0].quantity.value])).toEqual([
      ["11:00", 2], ["14:00", 3], ["11:00", 2], ["14:00", 3]
    ]);
    expect(calculateTotalUnits({ dosage: wire, ...query })).toMatchObject({ totalUnits: 10, unit: "mL" });
  }
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of forms(parsed)) {
    verify(wire);
    for (const target of ["en", "th"] as const) {
      const regenerated = parseSig(formatSig(wire, "long", { locale: target, realizationMode: "normalized" }),
        { locale: target });
      expect(regenerated.meta.leftoverText).toBeFalsy();
      verify(regenerated.meta.canonical.course!);
    }
  }
});

it("does not grant or suppress instructions when the local finite source is signed or absent", () => {
  const source = "Do not eat food. Take 2 mL orally at 11:00.";
  for (const wire of forms(parseSig(source))) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.syntax?.instructionGraph?.actions.map(action =>
      [action.predicate.lemma, action.polarity]) ?? [])).toEqual([["eat-food", AdvicePolarity.Negate]]);
    expect(calculateTotalUnits({ dosage: wire, ...query })).toMatchObject({ totalUnits: 4, unit: "mL" });
  }
  for (const wire of forms(parseSig("Take 2 mL orally at 11:00. Take 3 mL at 14:00."))) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])).toEqual([]);
    expect(calculateTotalUnits({ dosage: wire, ...query })).toMatchObject({ totalUnits: 10, unit: "mL" });
  }
});
