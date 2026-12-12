import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z", immediate = "2027-01-01T00:00:00+00:00";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const lead = "Take 1 tablet now, ";
function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const result = parseSig(source, options);
  expect(options).toEqual(initial);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

const registered = { code: "inspect", display: "Check", semanticClass: "observe", procedural: true,
  realizer: "object-duration" as const, argumentParser: "object-duration" as const };

it.each([
  "Observe for dizziness twice daily",
  "Observe for dizziness every 6 hours before exercise",
  "Observe for dizziness every 6 hours for 3 days",
  "Observe for dizziness every 6 hours at 8 am",
  "Observe for dizziness PRN every 6 hours",
  "Observe for dizziness daily if dizzy",
  "Monitor for fever daily",
  "Inspect for fever daily",
  "Observe for Zorbix daily"
])("assigns the finding to its monitoring head in %s", source => {
  const options = source.startsWith("Inspect") ? { instructionActionMap: { inspect: registered } } : undefined;
  for (const dosage of views(source, options)) {
    const first = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(first.asNeeded).toBeFalsy();
    const graph = first.syntax?.instructionGraph;
    const args = graph?.actions[0].args;
    expect(args?.[0]).toMatchObject({ role: "object", relation: "for",
      text: source.includes("fever") ? "fever" : source.includes("Zorbix") ? "Zorbix" : "dizziness" });
    expect(args?.some(arg => arg.role === "time")).toBe(true);
    if (source.includes("PRN"))
      expect(args).toContainEqual(expect.objectContaining({ role: "manner", text: "PRN" }));
    if (source.endsWith("if dizzy"))
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
    if (source.endsWith("exercise"))
      expect(args).toContainEqual(expect.objectContaining({ role: "activity", relation: "before" }));
    if (source.endsWith("days"))
      expect(args).toContainEqual(expect.objectContaining({ role: "duration", relation: "for" }));
    for (const style of ["long", "short"] as const) {
      const en = formatSig(dosage, style, { locale: "en", realizationMode: "normalized" });
      expect(en).not.toMatch(/use the medication/iu);
      expect(en.match(/for (?:dizziness|fever|zorbix)/giu)).toHaveLength(1);
      if (source.includes("dizziness")) {
        const th = formatSig(dosage, style, { locale: "th", realizationMode: "normalized" });
        expect(th).toContain("สังเกตอาการเวียนศีรษะ");
        if (source.includes("PRN")) expect(th.match(/เมื่อจำเป็น/gu)).toHaveLength(1);
      }
    }
    expect(nextDueDoses(dosage, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});

it.each(["Observe for dizziness", "Observe for dizziness PRN", "Observe for 30 minutes"])(
  "retains a mandatory twice daily dose alongside %s", observation => {
    for (const dosage of views(observation + " once daily and take 1 tablet twice daily")) {
      const first = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(first.asNeeded).toBeFalsy();
      expect(first.amounts?.[0].quantity?.value).toBe(1);
      expect(first.schedule?.recurrence?.frequency).toBe(2);
      expect(nextDueDoses(dosage, query).map(d => d.slice(11, 16))).toEqual(["08:00", "20:00", "08:00", "20:00", "08:00", "20:00"]);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(8);
    }
  });

it.each(["Observe for 30 minutes daily", "Observe for 3 days twice daily"])(
  "distinguishes the measured monitoring duration in %s", source => {
    for (const dosage of views(source)) {
      const first = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(first.syntax?.instructionGraph?.actions[0].args).toMatchObject([
        { role: "duration", relation: "for" }, { role: "time" }
      ]);
      expect(nextDueDoses(dosage, query)).toEqual([]);
    }
  });

it.each([true, false])("applies definesDose=%s only to an accepted amount", definesDose => {
  const options = { instructionActionMap: { check: { ...registered, acceptsAmount: true, definesDose } } };
  for (const dosage of views(lead + "check glucose daily", options)) {
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
  for (const dosage of views("Check 2 tablets daily at 08:00", options)) {
    if (definesDose) {
      expect(nextDueDoses(dosage, query).map(d => d.slice(11, 16))).toEqual(Array(6).fill("08:00"));
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(8);
    } else {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
    }
  }
});

it("keeps the authored medication indication and its own dose", () => {
  for (const dosage of views("Take 1 tablet for pain daily")) {
    const first = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(first.asNeeded).toBe(true);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(4);
  }
});
