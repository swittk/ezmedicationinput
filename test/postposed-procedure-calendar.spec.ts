import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";
import type { MedicationConditionEvaluator } from "../src/types";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  frequencyDefaults: { byCode: { BID: ["07:15", "19:45"] } }, eventClock: { MORN: "07:15" }, limit: 14 };
const application = "Pour 2 mL into the palm and rub into the scalp";
const rinse = ", then rinse the arm twice daily as needed";
const hold = ". Hold on Friday if pulse <60.";

function views(source: string) {
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)];
}

it.each([
  { first: application, calendar: "", count: 14, verb: "Hold" },
  { first: "Shake well. Pour 2 mL into the palm. Rub into the scalp", calendar: "", count: 14, verb: "Hold" },
  { first: application, calendar: " on Mondays and Fridays", count: 4, verb: "Hold" },
  { first: application, calendar: " on Mondays and Fridays", count: 4, verb: "Skip" },
  { first: "Shake well. Pour 2 mL into the palm. Rub into the scalp", calendar: "", count: 14, verb: "Withhold" }
])("retains each local command and delimiter with $first with $calendar and $verb", ({ first, calendar, count, verb }) => {
  const command = verb + " on Friday";
  const source = first + rinse + calendar + ". " + command + " if pulse <60.";
  for (const view of views(source)) {
    const dosage = JSON.parse(JSON.stringify(view));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(2);
    const [a] = stages[0].administrations, [b] = stages[1].administrations;
    expect(a.target?.text).toBe("scalp");
    expect(a.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(a.predicate).toBeUndefined();
    expect(a.asNeeded).toBeFalsy();
    expect(a.syntax?.instructionGraph?.actions.map(f => f.predicate.lemma).slice(-2)).toEqual(["pour", "rub"]);
    expect(b.target?.text).toBe("arm");
    expect(b.asNeeded).toBe(true);
    expect(b.amounts?.length ?? 0).toBe(0);
    const actions = b.syntax!.instructionGraph!.actions;
    expect(actions).toHaveLength(2);
    expect(actions[0].predicate.lemma).toBe("rinse");
    expect(actions[1].predicate.lemma).toBe(verb === "Hold" ? "hold" : "withhold-administration");
    expect(actions[1].predicate.semanticClass).toBe("withhold-administration");
    expect(source.slice(actions[1].span.start, actions[1].span.end)).toBe(command);
    const marker = source.indexOf(command) - 2;
    expect(b.syntax?.instructionGraph?.relations).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "then", implicit: true, fromActionIndex: 0, toActionIndex: 1,
        text: ".", span: { start: marker, end: marker + 1 } }),
      expect.objectContaining({ kind: "if", toActionIndex: 1, text: "if pulse <60" })
    ]));
    expect(b.predicate).toBeUndefined();
    expect(b.conditionTarget?.excludedWeekdays).toEqual(["fri"]);
    expect(() => calculateTotalUnits({ dosage, ...week })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    // The first phase has no authored duration. Exercise the imported
    // second administration directly without inventing a start offset.
    for (const pulse of [50, 70]) {
      const consulted = new Set<string>();
      const evaluateCondition: MedicationConditionEvaluator = (condition, at) => {
        if (at < "2027-01-11") consulted.add(at.slice(0, 10));
        return evaluateMedicationCondition(condition, { pulse });
      };
      const times = nextDueDosesDetailed(b, { ...week, evaluateCondition }).filter(d => d.time < "2027-01-11");
      expect([...consulted]).toEqual(["2027-01-08"]);
      expect(times).toHaveLength(pulse === 50 ? count - 2 : count);
      expect(times.filter(d => d.time.startsWith("2027-01-08"))).toHaveLength(pulse === 50 ? 0 : 2);
    }
  }
}, 20000);

it.each(["Hold", "Skip", "Withhold"])("keeps a plain %s on the rinse while the measured application remains daily", verb => {
  for (const view of views(application + " in the morning" + rinse + ". " + verb + " on Friday.")) {
    const dosage = JSON.parse(JSON.stringify(view));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages[0].administrations[0].excludedWeekdays).toBeUndefined();
    expect(stages[1].administrations[0].excludedWeekdays).toEqual(["fri"]);
    expect(calculateTotalUnits({ dosage, ...week }).totalUnits).toBe(14);
  }
});

it.each([
  { first: application, calendar: "", count: 14 },
  { first: "Shake well. Pour 2 mL into the palm. Rub into the scalp", calendar: "", count: 14 },
  { first: application, calendar: " on Mondays and Fridays", count: 4 }
])("preserves both sites and tests only Friday for $first with $calendar", ({ first, calendar, count }) => {
  for (const view of views(first + rinse + calendar + hold)) {
    const dosage = JSON.parse(JSON.stringify(view));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(2);
    const [a] = stages[0].administrations, [b] = stages[1].administrations;
    expect(a.target?.text).toBe("scalp");
    expect(a.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(a.predicate).toBeUndefined();
    expect(a.asNeeded).toBeFalsy();
    expect(a.syntax?.instructionGraph?.actions.map(f => f.predicate.lemma).slice(-2)).toEqual(["pour", "rub"]);
    expect(b.target?.text).toBe("arm");
    expect(b.asNeeded).toBe(true);
    expect(b.amounts?.length ?? 0).toBe(0);
    expect(b.syntax?.instructionGraph?.actions.map(f => f.predicate.lemma)).toEqual(["rinse", "hold"]);
    expect(b.predicate).toBeUndefined();
    expect(b.conditionTarget?.excludedWeekdays).toEqual(["fri"]);
    expect(() => calculateTotalUnits({ dosage, ...week })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    // The first phase has no authored duration. Exercise the imported
    // second administration directly without inventing a start offset.
    for (const pulse of [50, 70]) {
      const consulted = new Set<string>();
      const evaluateCondition: MedicationConditionEvaluator = (condition, at) => {
        if (at < "2027-01-11") consulted.add(at.slice(0, 10));
        return evaluateMedicationCondition(condition, { pulse });
      };
      const times = nextDueDosesDetailed(b, { ...week, evaluateCondition }).filter(d => d.time < "2027-01-11");
      expect([...consulted]).toEqual(["2027-01-08"]);
      expect(times).toHaveLength(pulse === 50 ? count - 2 : count);
      expect(times.filter(d => d.time.startsWith("2027-01-08"))).toHaveLength(pulse === 50 ? 0 : 2);
    }
  }
}, 20000);

it("keeps a plain Friday exclusion on the rinse while the measured application remains daily", () => {
  for (const view of views(application + " in the morning" + rinse + ". Hold on Friday.")) {
    const dosage = JSON.parse(JSON.stringify(view));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages[0].administrations[0].excludedWeekdays).toBeUndefined();
    expect(stages[1].administrations[0].excludedWeekdays).toEqual(["fri"]);
    expect(calculateTotalUnits({ dosage, ...week }).totalUnits).toBe(14);
  }
});
