import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";
import { followingCourseDurationHeaderAt } from "../src/hpsg/timing-lexicon";
import { lexInput } from "../src/lexer/lex";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["Take 1 tablet daily for the first 3 days", 3, "d", 3],
  ["For the first 3 days take 1 tablet daily", 3, "d", 3],
  ["Take 1 tablet daily for first 2 days", 2, "d", 2],
  ["Take 1 tablet daily for the first two weeks", 2, "wk", 4],
  ["Take 1 tablet daily for the initial 3 days", 3, "d", 3],
  ["Take 1 tablet daily for the first 3 days then 2 tablets daily", 3, "d", 5],
  ["Put 1 drop right eye every hour for the first 2 days then every 4 hours", 2, "d", 60]
] as const)("uses the initial cardinal as the first course length in %s", (source, value, unit, total) => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(source.includes("then") ? 2 : 1);
    const first = stages[0].administrations[0];
    expect(first.asNeeded).toBeFalsy();
    const length = first.schedule?.recurrence?.courseLength;
    expect(length?.value).toBe(value);
    expect(length?.code ?? length?.unit).toBe(unit);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
    for (const due of nextDueDosesDetailed(dosage, query)) expect(due.asNeeded).toBeFalsy();
    for (const locale of ["en", "th"])
      expect(formatSig(dosage, "long", { locale, realizationMode: "normalized" })).not.toMatch(/as needed|เมื่อจำเป็น/iu);
  }
});

it("keeps explicit PRN and the initial duration on a dependent repeat", () => {
  for (const dosage of views("Take 1 tablet now, repeat 2 tablets every morning for the first 3 days PRN")) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "amount", text: "2 tablets" }, { role: "time", text: "every morning" },
      { role: "duration", text: "for the first 3 days" }, { role: "manner", text: "PRN" }
    ]);
    expect(nextDueDosesDetailed(dosage, query).map(d => d.asNeeded)).toEqual([false]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["the first dose", "the first 3 headaches", "the first 3 days of each month",
  "the first 3 days after surgery"])("does not license a standalone course header for %s", phrase => {
  expect(followingCourseDurationHeaderAt(lexInput("for " + phrase), 0)).toBeUndefined();
});
