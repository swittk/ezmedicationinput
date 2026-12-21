import { expect, it, vi } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";
import { nativeCombinationStrategies } from "../src/hpsg/native-combination-registry";

const cases = [
  { locale: "en" as const, method: "gargle", phrase: (dose: number, duration: number) =>
    `Gargle ${dose} mL for 1 minute, then spit, avoid food and water for ${duration} minutes.` },
  { locale: "th" as const, method: "swish", phrase: (dose: number, duration: number) =>
    `กลั้วปาก ${dose} mL 1 นาที แล้วบ้วนทิ้ง งดอาหารและน้ำ ${duration} นาที.` }
];

for (const { locale, method, phrase } of cases) {
  it(`keeps each antecedent Amount and local avoidance interval in its own consecutive procedure (${locale})`, () => {
    const fold = nativeCombinationStrategies.independentIntervalFold;
    const previous = fold.run;
    let calls = 0;
    const visits = vi.spyOn(fold, "run").mockImplementation((count, visit) =>
      previous(count, (start, split, end) => {
        calls++;
        return visit(start, split, end);
      }));
    try {
      for (const width of [2, 4, 8]) {
        calls = 0;
        const source = Array.from({ length: width }, (_, index) => phrase(index + 10, index + 30)).join(" ");
        const parsed = parseSig(source, { locale });
        expect(parsed.meta.leftoverText).toBeUndefined();
        expect(calls).toBe(width - 1);
        const freshR6 = structuredClone(parsed.fhirNext);
        for (const view of [
          parsed.meta.canonical.course!, structuredClone(parsed.fhir), freshR6,
          structuredClone(projectCanonicalCourse(importCanonicalCourse(freshR6)).fhir)
        ]) {
          const rows = [];
          for (const stage of importCanonicalCourse(view).stages)
            for (const row of stage.administrations) rows.push(row);
          expect(rows).toHaveLength(width);
          for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            expect(row.amounts?.[0]?.quantity).toMatchObject({ value: i + 10, unit: "mL" });
            expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
            const actions = row.syntax?.instructionGraph?.actions;
            expect(actions?.map(action => action.predicate.lemma)).toEqual([method, "spit", "avoid"]);
            const [wash, spit, avoid] = actions!;
            expect(wash.args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity).toEqual({ value: 1, unit: "min" });
            expect(spit.args.every(arg => arg.role !== AdviceArgumentRole.Duration)).toBe(true);
            expect(avoid.polarity).not.toBe("negate");
            expect(avoid.args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity)
              .toEqual({ value: i + 30, unit: "min" });
          }
        }
      }
    } finally {
      visits.mockRestore();
    }
  });
}

it("leaves scheduled medication and a genuine shared prohibition on their original scopes", () => {
  const scheduled = parseSig("Take 1 tablet daily. Avoid food and water for 30 minutes.");
  const dose = scheduled.meta.canonical.clauses[0];
  expect(dose.dose).toMatchObject({ value: 1, unit: "tab" });
  expect(dose.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  expect(dose.schedule?.duration).toBeUndefined();
  const shared = parseSig("Do not swallow or drink for 30 minutes.");
  const commands = shared.meta.canonical.clauses[0].instructionGraph?.actions;
  expect(commands?.map(action => [action.predicate.lemma, action.polarity])).toEqual([
    ["swallow", "negate"], ["drink", "negate"]
  ]);
  expect(commands?.[0].args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity)
    .toEqual({ value: 30, unit: "min" });
  expect(commands?.[1].args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity)
    .toEqual({ value: 30, unit: "min" });
});
