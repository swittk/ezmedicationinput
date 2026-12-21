import { expect, it } from "vitest";
import { getMedicationInstructionAction, importCanonicalCourse, parseSig, type ParseOptions } from "../src";

const clinic: ParseOptions = { instructionActionMap: {
  heatbox: { ...getMedicationInstructionAction("warm")!, code: "clinic-heat", display: "Heatbox", aliases: ["heatbox"], i18n: undefined }
} };
it.each([
  ["Rinse mouth with 15 mL water then warm the bottle", "warm", false],
  ["Rinse mouth with 15 mL water; warm the bottle", "warm", true],
  ["บ้วนปากด้วยน้ำ 15 มล. แล้วอุ่นขวด", "warm", false],
  ["Rinse mouth with 15 mL water then heatbox the bottle", "clinic-heat", false]
] as const)("keeps the selected material amount and the separate preparation in %s", (text, lemma, implicit) => {
  const p = parseSig(text, clinic);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.map(x => [x.quantity?.value, x.quantity?.unit])).toEqual([[15, "mL"]]);
    const graph = rows[0].syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["rinse_mouth", lemma]);
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({ role: "amount", quantity: { value: 15, unit: "mL" } }));
    expect(graph.actions[1].args.map(a => a.role)).toEqual(["container"]);
    expect(graph.relations?.map(r => [r.kind, !!r.implicit])).toEqual([["then", implicit]]);
  }
});

it("retains distinct amounts when two complete measured preparation programs repeat", () => {
  const text = "Rinse mouth with 15 mL water then warm the bottle. Rinse mouth with 10 mL water then warm the bottle.";
  const p = parseSig(text);
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(s => s.administrations);
    expect(rows.map(m => [m.amounts?.[0]?.quantity?.value, m.amounts?.[0]?.quantity?.unit, m.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)]))
      .toEqual([[15, "mL", ["rinse_mouth", "warm"]], [10, "mL", ["rinse_mouth", "warm"]]]);
  }
});

it("does not turn the selected warm material into an independent command or its volume into the next tablet dose", () => {
  const p = parseSig("Rinse mouth with 15 mL warm water then take 2 tablets");
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(s => s.administrations);
    expect(rows.flatMap(m => m.amounts ?? []).map(a => [a.quantity?.value, a.quantity?.unit])).toEqual([[2, "tab"]]);
    expect(rows.flatMap(m => m.syntax?.instructionGraph?.actions ?? []).some(a => a.predicate.lemma === "warm")).toBe(false);
  }
});

it("keeps the whole sequence marker inside each measured procedure when an independent sentence follows", () => {
  const text = "บ้วนปากด้วยน้ำ 15 มล. แล้วอุ่นขวด. บ้วนปากด้วยน้ำ 10 มล. แล้วอุ่นขวด.";
  const p = parseSig(text);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(s => s.administrations);
    expect(rows.map(m => [m.amounts?.[0]?.quantity?.value, m.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma),
      m.syntax?.instructionGraph?.relations?.map(r => [r.kind, !!r.implicit])]))
      .toEqual([[15, ["rinse_mouth", "warm"], [["then", false]]], [10, ["rinse_mouth", "warm"], [["then", false]]]]);
  }
});
