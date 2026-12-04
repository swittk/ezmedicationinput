import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, AdvicePolarity, formatSig, parseSig, RouteCode } from "../src";
import { parseInstructionActionProgram } from "../src/instruction-action-parser";

const sources = [
  ["Wash hands, pull lower eyelid down, instill one drop in right eye, close eye.", "54485002"],
  ["Instill one drop in both eyes twice daily; do not touch dropper tip to eye.", "54485002"],
  ["Shake bottle before use; instill one drop in left eye at bedtime.", "54485002"],
  ["Shake inhaler, exhale fully, inhale one puff, hold breath 10 seconds.", "447694001"],
  ["Inhale 2 puffs twice daily; rinse mouth and spit after use.", "447694001"],
  ["Prime nasal spray with 6 sprays before first use; spray 2 sprays in each nostril daily.", "46713006"],
  ["Instill one drop into affected ear twice daily; keep ear upward for 1 minute.", "10547007"]
];

describe("governed route source ownership", () => {
  it.each(sources)("reparses the complete generated route for %s", (source, route) => {
    const parsed = parseSig(source);
    const expected = parsed.fhir[0];
    expect(expected.route?.coding).toContainEqual(expect.objectContaining({ code: route }));
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const generated = formatSig(input, "long", { locale: "en", realizationMode: "roundtrip" });
      const reparsed = parseSig(generated, { locale: "en" });
      const row = reparsed.fhir[0];
      expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: route }));
      expect(row.site?.coding?.map(({ system, code }) => ({ system, code })))
        .toEqual(expected.site?.coding?.map(({ system, code }) => ({ system, code })));
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({
        value: expected.doseAndRate?.[0]?.doseQuantity?.value,
        unit: expected.doseAndRate?.[0]?.doseQuantity?.unit
      });
      expect(row.timing?.repeat?.frequency).toBe(expected.timing?.repeat?.frequency);
      expect(row.timing?.repeat?.when).toEqual(expected.timing?.repeat?.when);
      expect(reparsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.opaqueSpans ?? [])).toEqual([]);
      expect(row.additionalInstruction?.some(instruction => /^via /i.test(instruction.text ?? ""))).not.toBe(true);
    }
  });

  it("closes the selected amount before the complete route governor", () => {
    const source = "Inhale 2 puffs via inhalation twice daily";
    const action = parseInstructionActionProgram(source).frames[0];
    expect(action.sourceText).toBe("Inhale 2 puffs");
    expect(action.args).toEqual([expect.objectContaining({
      role: AdviceArgumentRole.Amount, quantity: { value: 2, unit: "puff" }
    })]);
  });

  it("keeps a prohibited route inside the negative action", () => {
    const source = "Do not instill 1 drop via otic route";
    const action = parseInstructionActionProgram(source).frames[0];
    expect(action.polarity).toBe(AdvicePolarity.Negate);
    expect(action.sourceText).toBe(source);
    const parsed = parseSig(source);
    expect(parsed.fhir[0]?.route).toBeUndefined();
    expect(parsed.fhir[0]?.method).toBeUndefined();
    expect(parsed.fhir[0]?.doseAndRate).toBeUndefined();
    expect(parsed.longText).toMatch(/do not instill/i);
    expect(parsed.longText).toMatch(/otic route/i);
  });

  it("keeps a preceding prohibited route separate from the affirmative route", () => {
    const source = "Do not instill via otic route; instill 1 drop via ophthalmic route in the right eye";
    const parsed = parseSig(source);
    expect(parsed.fhir[0]?.route?.coding).toContainEqual(expect.objectContaining({ code: "54485002" }));
    expect(parsed.fhir[0]?.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "drop" });
    const prohibition = parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.actions ?? [])
      .find(action => action.polarity === AdvicePolarity.Negate);
    expect(prohibition?.sourceText).toBe("Do not instill via otic route");
    expect(parsed.longText).toMatch(/otic route/i);
    expect(parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.opaqueSpans ?? [])).toEqual([]);
  });

  it("uses the registered provider for the complete governed route daughter", () => {
    const source = "Inject 1 mL via peripheral line";
    const options = { routeMap: { "peripheral line": RouteCode["Intravenous route"] } };
    const parsed = parseSig(source, options);
    expect(parsed.fhir[0]?.route?.coding).toContainEqual(expect.objectContaining({ code: "47625008" }));
    expect(parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.opaqueSpans ?? [])).toEqual([]);
    expect(parseInstructionActionProgram(source, 0, options).frames[0]?.sourceText).toBe("Inject 1 mL");
  });

  it("retains the bare route alias without adding an opaque suffix", () => {
    const parsed = parseSig("Instill 1 drop ophthalmically");
    expect(parsed.fhir[0]?.route?.coding).toContainEqual(expect.objectContaining({ code: "54485002" }));
    expect(parsed.meta.canonical.clauses.flatMap(c => c.instructionGraph?.opaqueSpans ?? [])).toEqual([]);
  });

  it("does not infer a route from an administration device", () => {
    const source = "Instill 1 mL via the catheter";
    const parsed = parseSig(source);
    expect(parsed.fhir[0]?.route).toBeUndefined();
    expect(parsed.longText).toMatch(/catheter/i);
    expect(parseInstructionActionProgram(source).frames[0]?.sourceText).toBe(source);
  });
});
