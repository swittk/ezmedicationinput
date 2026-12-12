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

it.each([".", ",", ";", ""])("selects the procedure and the measured preparation with delimiter '%s'", mark => {
  const source = "Shake well" + mark + " Pour 2 mL into the palm" + mark +
    " Rub into the scalp" + mark + " then rinse the arm twice daily as needed" + mark +
    " Skip on Sunday if pulse <60.";
  for (const view of views(source)) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
    expect(stages).toHaveLength(2);
    const [a] = stages[0].administrations, [b] = stages[1].administrations;
    expect(a.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(a.target?.text).toBe("scalp");
    expect(a.asNeeded).toBeFalsy();
    expect(a.conditionTarget).toBeUndefined();
    const first = a.syntax!.instructionGraph!.actions;
    expect(first.map(f => f.predicate.lemma)).toEqual(["shake", "pour", "rub"]);
    expect(first[0].args).toEqual([expect.objectContaining({ role: "manner", text: "well" })]);
    expect(first[1].args.some(arg => arg.role === "manner")).toBe(false);
    const graph = b.syntax!.instructionGraph!;
    expect(graph.actions.map(f => f.predicate.lemma)).toEqual(["rinse", "withhold-administration"]);
    expect(b.target?.text).toBe("arm");
    expect(b.asNeeded).toBe(true);
    expect(b.amounts?.length ?? 0).toBe(0);
    expect(b.conditionTarget?.excludedWeekdays).toEqual(["sun"]);
    const then = graph.relations?.find(r => r.kind === "then");
    if (mark) {
      const at = source.indexOf("Skip") - 2;
      expect(then).toMatchObject({ fromActionIndex: 0, toActionIndex: 1, text: mark, span: { start: at, end: at + 1 } });
    } else expect(then).toBeUndefined();
    for (const pulse of [50, 70]) {
      const consulted = new Set<string>();
      const evaluateCondition: MedicationConditionEvaluator = (condition, at) => {
        if (at < "2027-01-11") consulted.add(at.slice(0, 10));
        return evaluateMedicationCondition(condition, { pulse });
      };
      const times = nextDueDosesDetailed(b, { ...week, evaluateCondition }).filter(d => d.time < "2027-01-11");
      expect([...consulted]).toEqual(["2027-01-10"]);
      expect(times).toHaveLength(pulse === 50 ? 12 : 14);
    }
  }
});

it("keeps a following withholding predicate out of the as-needed reason", () => {
  const source = application + " then rinse the arm twice daily as needed Hold if dizzy.";
  for (const view of views(source)) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
    expect(stages).toHaveLength(2);
    const [rinse] = stages[1].administrations;
    expect(rinse.asNeeded).toBe(true);
    expect(rinse.syntax?.instructionGraph?.actions.map(f => f.predicate.lemma)).toEqual(["rinse", "hold"]);
    expect(rinse.syntax?.instructionGraph?.relations).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "if", toActionIndex: 1, text: "if dizzy" })
    ]));
    expect(rinse.conditionTarget?.condition).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
  }
});

it.each(["Hold on Friday", "Hold if dizzy", "Hold on ice"])("honors the complete configured reason %s", text => {
  const coding = { system: "urn:clinic", code: "special", display: text };
  const p = parseSig("Take 1 tablet twice daily as needed " + text + ".", {
    locale: "en", prnReasonMap: { [text]: { text, coding } }
  });
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const [row] = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations;
    expect(row.syntax?.prn?.reason).toMatchObject({ text, coding });
    expect(row.predicate).toBeUndefined();
    expect(row.excludedWeekdays?.length ?? 0).toBe(0);
    expect(row.syntax?.instructionGraph?.actions.length ?? 0).toBe(0);
  }
});

it("requires calendar evidence before interpreting a following nominal as a withholding day", () => {
  for (const text of ["Hold", "Hold on ice", "Hold yours"]) {
    for (const view of views("Take 1 tablet twice daily as needed " + text + ".")) {
      const [row] = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations;
      expect(row.syntax?.instructionGraph?.actions.length ?? 0).toBe(0);
      expect(row.excludedWeekdays?.length ?? 0).toBe(0);
    }
  }
  for (const view of views("Take 1 tablet twice daily as needed Hold on Friday.")) {
    const [row] = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations;
    expect(row.excludedWeekdays).toEqual(["fri"]);
    expect(row.syntax?.prn?.reason).toBeUndefined();
    expect(calculateTotalUnits({ dosage: row, ...week }).totalUnits).toBe(12);
  }
});
