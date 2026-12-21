import { expect, it, vi } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse } from "../src";
import { nativeCombinationStrategies } from "../src/hpsg/native-combination-registry";

const options = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 7,
  frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
    byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};
const cases = [
  { locale: "en" as const, standing: "Take 1 tablet daily.",
    date: (i: number) => `starting 2027-01-${13 + i}`,
    phrase: (i: number, date: string) => `Do not ${i % 2 ? "chew" : "crush"} or take ${i + 1} ${i ? "tablets" : "tablet"} ${i % 2 ? "twice daily" : "daily"} ${date}.` },
  { locale: "th" as const, standing: "รับประทาน 1 เม็ด วันละครั้ง.",
    date: (i: number) => `ตั้งแต่วันที่ ${13 + i}/1/2570`,
    phrase: (i: number, date: string) => `ห้าม${i % 2 ? "เคี้ยว" : "บด"}หรือรับประทาน ${i + 1} เม็ด ${i % 2 ? "วันละ 2 ครั้ง" : "วันละครั้ง"} ${date}.` }
];

for (const source of cases) {
  it(`retains each separately prohibited measured warning with its original absolute date (${source.locale})`, () => {
    const strategy = nativeCombinationStrategies.independentIntervalFold;
    const run = strategy.run;
    let visits = 0;
    const spy = vi.spyOn(strategy, "run").mockImplementation((count, visit) =>
      run(count, (start, split, end) => {
        visits++;
        return visit(start, split, end);
      }));
    try {
      for (const width of [2, 4, 8]) {
        visits = 0;
        const parsed = parseSig(Array.from({ length: width }, (_, i) => source.phrase(i, source.date(i))).join(" "),
          { locale: source.locale });
        expect(parsed.meta.leftoverText).toBeUndefined();
        expect(visits).toBe(width - 1);
        const r6 = structuredClone(parsed.fhirNext);
        for (const view of [
          parsed.meta.canonical.course!, structuredClone(parsed.fhir), r6,
          structuredClone(projectCanonicalCourse(importCanonicalCourse(r6)).fhir)
        ]) {
          const rows = [];
          for (const stage of importCanonicalCourse(view).stages)
            for (const row of stage.administrations) rows.push(row);
          expect(rows).toHaveLength(width);
          for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            expect(row.amounts?.length ?? 0).toBe(0);
            expect(row.schedule?.recurrence?.frequency).toBeUndefined();
            const actions = row.syntax?.instructionGraph?.actions;
            expect(actions?.map(action => [action.predicate.lemma, action.polarity])).toEqual([
              [i % 2 ? "chew" : "crush", "negate"], ["take", "negate"]
            ]);
            expect(actions?.[1].args.find(argument => argument.role === AdviceArgumentRole.Amount)?.quantity)
              .toEqual({ value: i + 1, unit: "tab" });
            for (const action of actions!)
              expect(action.args.filter(argument => argument.role === AdviceArgumentRole.Time).map(argument => argument.text))
                .toContain(source.date(i));
          }
          expect(nextDueDoses(view, options)).toEqual([]);
        }
      }
    } finally {
      spy.mockRestore();
    }
  });

  it(`does not make authored amounts in later dated warnings executable beside a standing dose (${source.locale})`, () => {
    const input = source.standing + " " + source.phrase(0, source.date(0)) + " " + source.phrase(1, source.date(1));
    const parsed = parseSig(input, { locale: source.locale });
    const r6 = structuredClone(parsed.fhirNext);
    for (const view of [
      parsed.meta.canonical.course!, structuredClone(parsed.fhir), r6,
      structuredClone(projectCanonicalCourse(importCanonicalCourse(r6)).fhir)
    ]) {
      const administrations = [];
      for (const stage of importCanonicalCourse(view).stages)
        for (const row of stage.administrations)
          if (row.amounts?.length) administrations.push(row);
      expect(administrations).toHaveLength(1);
      expect(administrations[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(administrations[0].schedule?.recurrence?.frequency).toBe(1);
      expect(nextDueDoses(view, options)).toHaveLength(7);
    }
  });
}
