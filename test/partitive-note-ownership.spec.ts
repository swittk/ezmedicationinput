import { expect, it } from "vitest";
import { getMedicationInstructionAction, importCanonicalCourse, parseSig, type ParseOptions } from "../src";

const options: ParseOptions = { unitMap: { disclet: "tab" }, instructionActionMap: {
  sipmed: { ...getMedicationInstructionAction("take")!, code: "clinic-swallow", display: "Clinic swallow", aliases: [] }
} };
const doses = (source: string, options?: ParseOptions) => {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext].map(input =>
    importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(s => s.administrations));
};

it.each([2, 8])("keeps each of %i separate authored partitives on its actual standing dose", width => {
  const sources: string[] = [], notes: string[] = [], amounts: number[] = [];
  for (let i = 0; i < width; i++) {
    const note = i % 2 ? "a quarter of one biscuit if needed" : "half of a Glix";
    const amount = i + 1;
    sources.push("Sipmed " + amount + " tablets daily and " + note + ".");
    notes.push(note);
    amounts.push(amount);
  }
  for (const members of doses(sources.join(" "), options)) {
    expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual(amounts);
    expect(members.map(m => m.additionalInstructions?.map(n => n.text))).toEqual(notes.map(n => [n]));
    expect(members.every(m => !m.asNeeded && m.schedule?.recurrence?.frequency === 1)).toBe(true);
  }
});

it("keeps a real registered medication unit separate from another dose's nominal note", () => {
  const s = "Take 1 tablet daily and half of a disclet. Sipmed 2 tablets daily and half of a Glix.";
  for (const members of doses(s, options)) {
    expect(members.map(m => m.amounts?.[0]?.quantity)).toMatchObject([
      { value: 1, unit: "tab" }, { value: 0.5, unit: "tab" }, { value: 2, unit: "tab" }]);
    expect(members.map(m => m.additionalInstructions?.map(n => n.text) ?? [])).toEqual([[], [], ["half of a Glix"]]);
  }
});
