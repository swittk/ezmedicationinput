import { expect, it } from "vitest";
import { evaluateMedicationCondition, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", limit: 14,
  frequencyDefaults: { byCode: { BID: ["07:00", "19:00"] } } };

function views(source: string) {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, structuredClone(result.fhir), structuredClone(result.fhirNext)];
}

it.each([
  ["Shake well. Pour 4 mL into the palm. Rub into the arm, then rinse the leg twice daily as needed Hold on Tuesday if pulse <60.",
    4, "arm", "leg", "tue", "2027-01-05", "well", "pulse"],
  ["เขย่าให้ทั่ว. เท 3 มล. ลงฝ่ามือ. Rub into the scalp แล้ว rinse the arm twice daily as needed. Hold on Friday ถ้าชีพจร < 60.",
    3, "scalp", "arm", "fri", "2027-01-08", "ให้ทั่ว", "ชีพจร"]
] as const)("restricts only the specified weekday on the undosed rinse in %s",
  (source, amount, applied, rinsed, day, date, manner, measurement) => {
    for (const input of views(source)) {
      const course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      expect(course.stages.map(s => s.administrations.length)).toEqual([1, 1]);
      const [application, rinse] = course.stages.map(s => s.administrations[0]);
      expect(application.target?.text).toBe(applied);
      expect(application.amounts).toMatchObject([{ quantity: { value: amount, unit: "mL" } }]);
      expect(application.conditionTarget).toBeUndefined();
      expect(application.asNeeded).toBeFalsy();
      const actions = application.syntax!.instructionGraph!.actions;
      expect(actions.map(a => a.predicate.lemma)).toEqual(["shake", "pour", "rub"]);
      expect(actions[0].args).toMatchObject([{ role: "manner", text: manner }]);
      expect(actions[1].args.some(a => a.role === "manner")).toBe(false);
      expect(rinse.target?.text).toBe(rinsed);
      expect(rinse.amounts?.length ?? 0).toBe(0);
      expect(rinse.asNeeded).toBe(true);
      expect(rinse.conditionTarget?.excludedWeekdays).toEqual([day]);
      expect(rinse.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["rinse", "hold"]);
      expect(rinse.conditionTarget?.condition).toMatchObject({
        kind: "not", condition: { kind: "measurement", name: measurement, operation: "lt", value: 60 }
      });
      for (const pulse of [50, 60, 70]) {
        const times = nextDueDoses(rinse, { ...week, evaluateCondition: c => evaluateMedicationCondition(c, { [measurement]: pulse }) })
          .filter(time => time < "2027-01-11");
        expect(times).toHaveLength(pulse === 50 ? 12 : 14);
        expect(times.filter(time => time.startsWith(date)).map(time => time.slice(11, 16)))
          .toEqual(pulse === 50 ? [] : ["07:00", "19:00"]);
      }
    }
  });

it.each(["arm", "wound"])("keeps the separate %s rinse without adding an unauthored hold", site => {
  const source = "Shake well. Pour 3 mL into the palm. Rub into the scalp, then rinse the " + site + " twice daily as needed.";
  for (const input of views(source)) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => r.target?.text)).toEqual(["scalp", site]);
    expect(rows[0].amounts).toMatchObject([{ quantity: { value: 3, unit: "mL" } }]);
    expect(rows[0].schedule?.recurrence).toBeUndefined();
    expect(rows[1].amounts?.length ?? 0).toBe(0);
    expect(rows[1].conditionTarget).toBeUndefined();
    expect(rows[1].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(rows[1].asNeeded).toBe(true);
    expect(rows[1].syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["rinse"]);
  }
});
