import { expect, it } from "vitest";
import { AdviceArgumentRole, formatSig, importCanonicalCourse, parseSig, type ParseOptions } from "../src";

const clinic: ParseOptions = { instructionConceptMap: {
  nerava: { role: AdviceArgumentRole.Material, code: "registered-material", display: "Nerava" },
  "blue powder": { role: AdviceArgumentRole.Substance, code: "registered-substance", display: "Blue powder" },
} };
function fresh(source: string, options = clinic) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext))];
}
it.each([
  ["Take 1 tablet nerava for 7 days", "registered-material", "material"],
  ["Take nerava 1 tablet for 7 days", "registered-material", "material"],
  ["Take 1 tablet blue powder for 7 days", "registered-substance", "substance"]
])("keeps the declared participant and the whole course: %s", (source, code, role) => {
  for (const input of fresh(source)) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    const duration = row.schedule?.recurrence?.courseLength;
    expect(duration?.value).toBe(7);
    expect(duration?.code ?? duration?.unit).toBe("d");
    expect(row.syntax?.instructionGraph?.actions?.flatMap(a => a.args)).toContainEqual(expect.objectContaining({
      role, coding: expect.objectContaining({ code }), quantity: expect.objectContaining({ value: 1, unit: "tab" })
    }));
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).match(/1 tablet/gi)).toHaveLength(1);
  }
});
it("keeps each separately measured product and does not give the first one the other's bedtime", () => {
  for (const input of fresh("Take 1 tablet blue powder. Take 2 tablets nerava at bedtime")) {
    const rows = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1,2]);
    expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([undefined, ["HS"]]);
    const ids = rows.map(r => r.syntax?.instructionGraph?.actions?.flatMap(a => a.args).filter(a => a.quantity && a.coding).map(a=>a.coding?.code));
    expect(ids).toEqual([["registered-substance"], ["registered-material"]]);
  }
});
it("keeps the same registered measured product non-executable under a prohibition", () => {
  for (const input of fresh("Do not take 2 tablets nerava")) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    expect(row.amounts).toBeUndefined();
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/do not take 2 tablets nerava/i);
  }
});
it("does not turn unknown storage prose into an identified medication or a seven-day course", () => {
  for (const input of fresh("Take 1 tablet store in refrigerator for 7 days")) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    expect(row.amounts?.[0].quantity?.value).toBe(1);
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.syntax?.instructionGraph?.actions?.flatMap(a=>a.args).some(a=>a.coding?.code === "registered-material")).not.toBe(true);
  }
});
