import { expect, it } from "vitest";
import { getMedicationInstructionAction, importCanonicalCourse, parseSig, type ParseOptions } from "../src";

const clinic: ParseOptions = { instructionActionMap: {
  heatbox: { ...getMedicationInstructionAction("warm")!, code: "clinic-heat", display: "Heatbox", aliases: ["heatbox"], i18n: undefined }
} };
it.each([
  ["Warm water at 9am.", "warm", "substance", "water", "9am"],
  ["อุ่นน้ำ เวลา 09:00.", "warm", "substance", "น้ำ", "09:00"],
  ["Warm the bottle at 9am.", "warm", "container", "the bottle", "9am"],
  ["อุ่นขวด เวลา 09:00.", "warm", "container", "ขวด", "09:00"],
  ["Heatbox water at 9am.", "clinic-heat", "substance", "water", "9am"]
])("keeps the complete preparation nominal and its local clock without inventing a dose from %s", (text, lemma, role, nominal, time) => {
  const p = parseSig(text, clinic);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(s => s.administrations);
    expect(rows.flatMap(r => r.amounts ?? [])).toEqual([]);
    expect(rows.flatMap(r => r.schedule?.recurrence?.clocks ?? [])).toEqual([]);
    expect(rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []).map(a =>
      [a.predicate.lemma, a.args.map(q => [q.role, q.text])])).toEqual([[lemma, [[role, nominal], ["time", time]]]]);
  }
});

it.each([
  ["Wash the wound with a little water. Warm water at 9am.", ["wash", "warm"], 2],
  ["Rinse mouth with a little water; then warm water at 9am.", ["rinse_mouth", "warm"], 1],
  ["ล้างแผลด้วยน้ำเล็กน้อย. อุ่นน้ำ เวลา 09:00.", ["wash", "warm"], 2],
  ["ล้างปากด้วยน้ำเล็กน้อย แล้วอุ่นน้ำ เวลา 09:00.", ["wash", "warm"], 1]
] as const)("keeps the care step separate from the following preparation's point: %s", (text, lemmas, rowCount) => {
  const p = parseSig(text);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(rowCount);
    expect(rows.flatMap(r => r.amounts ?? [])).toEqual([]);
    expect(rows.flatMap(r => r.schedule?.recurrence?.clocks ?? [])).toEqual([]);
    const actions = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(a => a.predicate.lemma)).toEqual(lemmas);
    expect(actions[0].args.some(q => q.role === "time")).toBe(false);
    expect(actions[1].args.map(q => [q.role, q.conceptId ?? q.normalized])).toEqual([["substance", "water"], ["time", "09:00:00"]]);
  }
});

it("does not let either preparation borrow the other clock when complete local programs repeat", () => {
  const p = parseSig("Rinse mouth with a little water; then warm water at 5pm. Rinse mouth with a little water; then warm water at 9am.");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(s => s.administrations);
    const actions = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(a => [a.predicate.lemma, a.args.find(q => q.role === "time")?.normalized])).toEqual([
      ["rinse_mouth", undefined], ["warm", "17:00:00"], ["rinse_mouth", undefined], ["warm", "09:00:00"]
    ]);
    expect(rows.flatMap(r => r.amounts ?? [])).toEqual([]);
  }
});
