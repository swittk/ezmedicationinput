import { describe, expect, it } from "vitest";
import { calculateTotalUnits, getMedicationInstructionAction, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const at = "2026-12-04T00:00:00Z";
const query = { from: at, orderedAt: at, timeZone: "UTC", limit: 18, durationValue: 7, durationUnit: "d" as const };
const target = "1 drop in right eye at 08:00 and 20:00";
const warning = "Withhold " + target + " for 4 doses within 7 days";
const tablet = "Take 2 tablets at 11:40 for 2 days";

function views(text: string, options?: ParseOptions) {
  const p = parseSig(text, options);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)].map(d => JSON.parse(JSON.stringify(d)));
}

describe("coordinated clock positions on a measured withholding target", () => {
  it.each([warning, "Omit " + target, "Skip " + target + " for 7 days, maximum 1 dose per day",
    "Hold " + target + " for 7 days", "Withhold 1 puff in left nostril at 20:00 and 08:00 for 7 days",
    warning.replace("08:00 and 20:00", "06:40, 13:50 and 21:10")])("does not administer the object of %s", text => {
    for (const d of views(text)) {
      const c = importCanonicalCourse(d);
      expect(c.instruction).toBe(text);
      expect(c.stages.some(s => s.administrations.some(a => a.amounts?.length))).toBe(false);
      expect(nextDueDoses(d, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: d, ...query })).toThrow(expect.objectContaining({ code: "missing-dose" }));
    }
  });

  it("keeps both original Clock arguments on the same warning", () => {
    for (const d of views(warning)) {
      const c = importCanonicalCourse(d);
      const f = c.stages.flatMap(s => s.administrations.flatMap(a => a.syntax?.instructionGraph?.actions ?? []))
        .find(a => a.predicate.semanticClass === "withhold-administration");
      expect(f?.args).toEqual(expect.arrayContaining([expect.objectContaining({ role: "object", text: "1 drop" }),
        expect.objectContaining({ role: "time", normalized: "08:00:00" }),
        expect.objectContaining({ role: "time", normalized: "20:00:00" })]));
    }
  });

  it.each([tablet + ". " + warning, warning + ". " + tablet])("preserves the separate authorized tablets: %s", text => {
    for (const d of views(text)) {
      expect(nextDueDoses(d, query)).toEqual(["2026-12-04T11:40:00+00:00", "2026-12-05T11:40:00+00:00"]);
      expect(calculateTotalUnits({ dosage: d, ...query })).toMatchObject({ totalUnits: 4, unit: "tab" });
    }
  });

  it("uses the configured withholding authority rather than a verb spelling", () => {
    const text = warning.replace("Withhold", "Duturn");
    const definition = getMedicationInstructionAction("withhold-administration")!;
    const options = { instructionActionMap: { duturn: { ...definition, code: "clinic-duturn", display: "Duturn" } } };
    for (const d of views(text, options)) expect(nextDueDoses(d, query)).toEqual([]);
  });
});

describe("a separately measured administration after the complete warning", () => {
  it.each([warning, "Omit " + target, warning.replace("right", "left"), warning.replace("08:00 and 20:00", "20:00 and 08:00")])(
    "retains the actual warning, not a positive ocular precursor: %s", signed => {
      for (const d of views(signed + ", then " + tablet)) {
        const c = importCanonicalCourse(d);
        const rows = c.stages.flatMap(s => s.administrations);
        expect(rows.filter(a => a.amounts?.length).map(a => a.amounts?.[0].quantity)).toEqual([
          expect.objectContaining({ value: 2, unit: "tab" })]);
        expect(rows.flatMap(a => a.syntax?.instructionGraph?.actions ?? []).some(a => a.predicate.semanticClass === "withhold-administration")).toBe(true);
        expect(nextDueDoses(d, query)).toEqual(["2026-12-04T11:40:00+00:00", "2026-12-05T11:40:00+00:00"]);
        expect(calculateTotalUnits({ dosage: d, ...query }).totalUnits).toBe(4);
      }
    });

  it("preserves the following administration's own explicit three-day delay", () => {
    for (const d of views(warning + ", then after 3 days " + tablet.toLowerCase())) {
      expect(nextDueDoses(d, query)).toEqual(["2026-12-07T11:40:00+00:00", "2026-12-08T11:40:00+00:00"]);
      expect(calculateTotalUnits({ dosage: d, ...query }).totalUnits).toBe(4);
    }
  });
  it("does not remove the clinical qualification from the later measured command", () => {
    for (const d of views(warning + ", then if dizzy, " + tablet.toLowerCase())) {
      const rows = importCanonicalCourse(d).stages.flatMap(s => s.administrations).filter(a => a.amounts?.length);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(rows[0].asNeeded || rows[0].predicate).toBeTruthy();
    }
  });
  it("keeps the two explicit measured follow-ups, not the withheld drops in either command", () => {
    const text = warning + ", then " + tablet + ". " + warning.replace("right", "left") + ", then take 3 capsules at 16:00 for 3 days.";
    for (const d of views(text)) {
      const rows = importCanonicalCourse(d).stages.flatMap(s => s.administrations).filter(a => a.amounts?.length);
      expect(rows.map(a => a.amounts?.[0].quantity)).toEqual([
        expect.objectContaining({ value: 2, unit: "tab" }), expect.objectContaining({ value: 3, unit: "cap" })]);
      const due = nextDueDoses(d, query);
      expect(due.filter(t => t.includes("T11:40:"))).toHaveLength(2);
      expect(due.filter(t => t.includes("T16:00:"))).toHaveLength(3);
      expect(due).toHaveLength(5);
      expect(() => calculateTotalUnits({ dosage: d, ...query })).toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
    }
  });
});
