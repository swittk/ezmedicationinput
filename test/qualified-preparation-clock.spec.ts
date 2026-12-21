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
