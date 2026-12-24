import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const q = { from, orderedAt: from, timeZone: "UTC", limit: 2, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
function wires(p: ReturnType<typeof parseSig>) {
  const r6 = structuredClone(p.fhirNext);
  return [structuredClone(p.meta.canonical.course!), structuredClone(p.fhir), r6, structuredClone(toFhirR5Dosages(r6))];
}
function flatten<A, T>(rows: readonly A[], select: (row: A) => readonly T[]) {
  const result: T[] = [];
  for (const row of rows) result.push(...select(row));
  return result;
}
const provider: ParseOptions = { instructionConceptMap: {
  "clinic review": { role: AdviceArgumentRole.Activity, display: "clinic review", code: "clinic-review" },
} };
it.each([
  ["Inhale 2 puffs at 08:00. Rinse mouth after whichever is used.", "after", "whichever is used", "08:00", 2, "puff", undefined],
  ["Rinse mouth after whichever is used. Take 1 capsule at 11:00.", "after", "whichever is used", "11:00", 1, "cap", undefined],
  ["บ้วนปากหลังทำงาน. รับประทาน 1 เม็ด เวลา 11:00.", "after", "ทำงาน", "11:00", 1, "tab", undefined],
  ["สูด 2 พัฟ เวลา 08:00. บ้วนปากหลังแปรงฟัน.", "after", "แปรงฟัน", "08:00", 2, "puff", undefined],
  ["Rinse mouth before clinic review. Take 1 tablet at 11:00.", "before", "clinic review", "11:00", 1, "tab", provider],
] as const)("keeps an independently governed Activity with its real measured prescription: %s",
  (source, relation, text, clock, quantity, unit, options) => {
    const original = parseSig(source, options);
    for (const p of [original, ...(["en", "th"] as const).map(locale => parseSig(
      formatSig(original.fhirNext, "long", { locale, realizationMode: "normalized" }), options))]) {
      expect(p.meta.leftoverText).toBeFalsy();
      for (const wire of wires(p)) {
        const rows = flatten(importCanonicalCourse(wire).stages, s => s.administrations);
        expect(flatten(rows, r => r.amounts ?? []).map(a => [a.quantity?.value, a.quantity?.unit])).toEqual([[quantity, unit]]);
        const care = flatten(rows, r => r.syntax?.instructionGraph?.actions ?? []).filter(a => a.predicate.lemma === "rinse_mouth");
        expect(care).toHaveLength(1);
        expect(care[0].args).toEqual([expect.objectContaining({ role: AdviceArgumentRole.Activity, relation, text })]);
        if (options) expect(care[0].args[0].coding?.code).toBe("clinic-review");
        expect(nextDueDoses(wire, q)).toEqual(["01", "02"].map(day => "2027-01-" + day + "T" + clock + ":00+00:00"));
        expect(calculateTotalUnits({ dosage: wire, ...q })).toMatchObject({ totalUnits: 2 * quantity, unit });
      }
    }
  });

it("does not lend the Activity a quantity or turn a prohibited medicine into a positive dose", () => {
  for (const v of wires(parseSig("Rinse mouth after whichever is used."))) {
    const rows=flatten(importCanonicalCourse(v).stages,s=>s.administrations);
    expect(flatten(rows,r=>r.amounts??[])).toEqual([]);
    const rinse=flatten(rows,r=>r.syntax?.instructionGraph?.actions??[]).find(f=>f.predicate.lemma==="rinse_mouth");
    expect(rinse?.args).toContainEqual(expect.objectContaining({role:AdviceArgumentRole.Activity,relation:"after",text:"whichever is used"}));
    expect(nextDueDoses(v,q)).toEqual([]);
    expect(calculateTotalUnits({dosage:v,...q}).totalUnits).toBe(0);
  }
  // A represented positive treatment with no amount is not nondosing care.
  for (const v of wires(parseSig("Instill the medication at noon.")))
    expect(()=>calculateTotalUnits({dosage:v,...q})).toThrowError(expect.objectContaining({code:"missing-dose"}));
  for (const v of wires(parseSig("Withhold 2 puffs at 08:00. Rinse mouth after whichever is used."))) {
    expect(flatten(flatten(importCanonicalCourse(v).stages,s=>s.administrations),r=>r.amounts??[])).toEqual([]);
    expect(nextDueDoses(v,q)).toEqual([]);
    const label=formatSig(v,"long",{locale:"en",realizationMode:"normalized"});
    expect(label).toMatch(/withhold/i);expect(label).toMatch(/rinse/i);expect(label).toMatch(/whichever is used/i);
  }
});
it("does not select either of two measured medicines or remove a signed care instruction", () => {
  for (const v of wires(parseSig("Inhale 2 puffs at 08:00 or take 1 capsule at 20:00. Rinse mouth after whichever is used."))) {
    const doses = flatten(importCanonicalCourse(v).stages, s => s.administrations).filter(a => a.amounts?.length);
    expect(doses.map(a => a.amounts?.[0].quantity?.value)).toEqual([2, 1]);
    expect(doses[0].choice?.groupId).toBe(doses[1].choice?.groupId);
    expect(doses[0].choice?.branchId).not.toBe(doses[1].choice?.branchId);
    expect(() => calculateTotalUnits({ dosage: v, ...q })).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
  for (const v of wires(parseSig("Do not rinse mouth after whichever is used. Take 1 tablet at 11:00."))) {
    const care = flatten(flatten(importCanonicalCourse(v).stages, s => s.administrations), a => a.syntax?.instructionGraph?.actions ?? []);
    expect(care).toEqual([expect.objectContaining({ polarity: "negate" })]);
    expect(calculateTotalUnits({ dosage: v, ...q })).toMatchObject({ totalUnits: 2, unit: "tab" });
  }
});
