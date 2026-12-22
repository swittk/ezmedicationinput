import { expect, it } from "vitest";
import { AdviceArgumentRole, type ParseOptions, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const fresh = <T,>(value: T): T => structuredClone(value);
const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 5 };
function views(source: string, options?: ParseOptions) {
  const parsed = parseSig(source, options), r6 = fresh(parsed.fhirNext);
  return [parsed.meta.canonical.course!, fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))];
}

it.each([
  ["Mix one packet with 120 mL of water then warm the water.", "mix", 120, "packet"],
  ["Mix one packet with a small amount of water then warm the water.", "mix", undefined, "packet"],
  ["ผสมยา 1 ซองกับน้ำ 120 มิลลิลิตร แล้วอุ่นน้ำ.", "mix", 120, "sachet"],
  ["Rinse with water then warm the bottle.", "rinse", undefined, undefined]
] as const)("keeps the original procedure Material and independently selected command: %s", (source, lemma, value, theme) => {
  for (const input of views(source)) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => action.predicate.lemma)).toEqual([lemma, "warm"]);
    expect(actions[0].args.find(arg => arg.role === AdviceArgumentRole.Substance))
      .toMatchObject({ conceptId: "water", relation: "with" });
    const material = actions[0].args.find(arg => arg.role === AdviceArgumentRole.Substance)!;
    if (value) expect(material.quantity).toMatchObject({ value, unit: "mL" });
    else expect(material.quantity).toBeUndefined();
    const selectedTheme = actions[0].args.find(arg => arg.role === AdviceArgumentRole.Theme);
    if (theme) expect(selectedTheme?.quantity).toMatchObject({ value: 1, unit: theme });
    else expect(selectedTheme).toBeUndefined();
    expect(rows.flatMap(row => row.syntax?.instructionGraph?.relations ?? []).map(edge => edge.kind)).toEqual(["then"]);
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
    expect(nextDueDosesDetailed(input, query)).toEqual([]);
  }
});

it.each([
  ["Mix one packet with 120 mL of water then warm the water.", "water then warm the water", AdviceArgumentRole.Material],
  ["Rinse with water then warm the bottle.", "water then warm the bottle", AdviceArgumentRole.Substance],
] as const)("does not split a registered whole nominal at its embedded connective: %s", (source, alias, role) => {
  const instructionConceptMap = { [alias]: { role, code: "clinic-whole-material", display: alias } };
  for (const input of views(source, { instructionConceptMap })) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
      .some(action => action.predicate.lemma === "warm")).toBe(false);
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
    expect(nextDueDosesDetailed(input, query)).toEqual([]);
  }
});
