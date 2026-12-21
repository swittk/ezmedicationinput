import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, getMedicationLexerLocalePack,
  importCanonicalCourse, nextDueDoses, parseSig, registerMedicationLexerLocalePack, toFhirR5Dosages,
  type MedicationConditionEvaluator } from "../src";

const from = "2026-12-07T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", limit: 10, eventClock: { MORN: "08:00" } };
const days = ["07", "08", "09", "10", "11", "12", "13"].map(day => "2026-12-" + day + "T08:00:00+00:00");
const en = "Take 1 tablet every morning for 7 days. ";
const th = "รับประทาน 1 เม็ด ทุกเช้า 7 วัน. ";
const localePack = getMedicationLexerLocalePack("en")!;

function views(source: string, locale: "en" | "th" = "en") {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeUndefined();
  expect(parsed.fhirNext.renderedInstruction).toBe(source);
  const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
  return [clone(parsed.meta.canonical.course!), clone(parsed.fhir), clone(parsed.fhirNext),
    clone(toFhirR5Dosages(parsed.fhir, parsed.course))];
}

function due(dosage: ReturnType<typeof views>[number], expected: string[], evaluateCondition?: MedicationConditionEvaluator) {
  const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
  expect(members).toHaveLength(1);
  expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
  expect(nextDueDoses(dosage, { ...week, evaluateCondition })).toEqual(expected);
  expect(calculateTotalUnits({ ...week, dosage, durationValue: 7, durationUnit: FhirPeriodUnit.Day, evaluateCondition }))
    .toMatchObject({ totalUnits: expected.length, unit: "tab" });
  return members[0];
}

it.each([
  ["en", en + "On Mondays, do not take 1 tablet.", "Mon", 1, true],
  ["en", en + "On Mondays, do not take 2 tablets.", "Mon", 2, false],
  ["en", en + "On Mondays, do not take 1 tablet at 20:00.", "Mon", 1, false],
  ["en", en + "On Mondays, do not take the morning dose.", "Mon", undefined, true],
  ["en", en + "On Mondays, skip the morning dose.", "Mon", undefined, true],
  ["en", en + "Do not take 1 tablet on Mondays.", "Mon", 1, true],
  ["th", th + "ห้ามรับประทาน 1 เม็ด วันจันทร์.", "จันทร์", 1, true]
] as const)("retains the authored weekday on the signed Action (%s): %s", (locale, source, day, amount, withheld) => {
  for (const dosage of views(source, locale)) {
    const member = due(dosage, withheld ? days.slice(1) : days);
    const actions = member.syntax?.instructionGraph?.actions ?? [];
    expect(actions.some(action => action.args.some(arg => arg.role === "time" &&
      arg.relation === "on" && arg.text?.includes(day)) &&
      (amount === undefined || action.args.some(arg => arg.role === "amount" && arg.quantity?.value === amount)))).toBe(true);
  }
});

it.each([
  ["On Mondays, do not take 1 tablet", true],
  ["Do not take 1 tablet on Mondays", true],
  ["On Mondays, do not take 1 tablet at 20:00", false]
] as const)("keeps the trailing predicate on its own Monday warning: %s", (warning, matches) => {
  const source = en + warning + " if dizzy.";
  for (const dosage of views(source)) {
    const dizzy: MedicationConditionEvaluator = predicate => evaluateMedicationCondition(predicate, { dizzy: true });
    const noDizziness: MedicationConditionEvaluator = predicate =>
      evaluateMedicationCondition(predicate, { dizzy: false, fever: true });
    const member = due(dosage, matches ? days.slice(1) : days, dizzy);
    due(dosage, days, noDizziness);
    if (matches)
      expect(member.conditionTarget).toMatchObject({ excludedWeekdays: ["mon"],
        condition: { kind: "not", condition: { kind: "state", name: "dizzy" } } });
  }
});

it.each([
  "On Mondays, do not take 2 tablets",
  "Do not take 2 tablets on Mondays"
])("keeps the mismatched active conditional Amount unresolved: %s", warning => {
  for (const dosage of views(en + warning + " if dizzy.")) {
    const dizzy: MedicationConditionEvaluator = predicate => evaluateMedicationCondition(predicate, { dizzy: true });
    const clear: MedicationConditionEvaluator = predicate => evaluateMedicationCondition(predicate, { dizzy: false, fever: true });
    expect(() => nextDueDoses(dosage, { ...week, evaluateCondition: dizzy }))
      .toThrow(/authored amount has no allocation/);
    const member = due(dosage, days, clear);
    expect(member.conditionTarget).toMatchObject({ dose: { value: 2, unit: "tab" }, excludedWeekdays: ["mon"],
      condition: { kind: "not", condition: { kind: "state", name: "dizzy" } } });
  }
});

it("uses the registered custom weekday without relocating its authored source", () => {
  registerMedicationLexerLocalePack({ locale: "en", apply: (tokens, input) =>
    (localePack.apply(tokens, input) ?? tokens).map(token =>
      token.lower === "zonaday" ? { ...token, canonical: "monday" } : token) });
  try {
    for (const dosage of views(en + "On zonaday, do not take 1 tablet.")) {
      const member = due(dosage, days.slice(1));
      expect(member.syntax?.instructionGraph?.actions?.some(action => action.args.some(arg =>
        arg.role === "time" && arg.relation === "on" && arg.text === "zonaday"))).toBe(true);
    }
  } finally {
    registerMedicationLexerLocalePack(localePack);
  }
});

it.each([
  ["en", en + "On Mondays, do not take 1 tablet if dizzy and call the clinic.", undefined],
  ["en", en + "Do not take 1 tablet on Mondays if dizzy and call the clinic.", undefined],
  ["en", en + "On Mondays, do not take 1 tablet if dizzy and do not call the clinic.", "negate"],
  ["en", en + "On Mondays, do not take 1 tablet if dizzy or call the clinic.", "negate"],
  ["th", th + "ห้ามรับประทาน 1 เม็ด วันจันทร์ ถ้าเวียนศีรษะ และโทรติดต่อคลินิก.", undefined]
] as const)("does not transfer a closed postfix warning to a new follow-up (%s): %s", (locale, source, polarity) => {
  for (const dosage of views(source, locale)) {
    const seesDizziness: MedicationConditionEvaluator = predicate =>
      evaluateMedicationCondition(predicate, { dizzy: true, เวียนศีรษะ: true });
    const noDizziness: MedicationConditionEvaluator = predicate =>
      evaluateMedicationCondition(predicate, { dizzy: false, เวียนศีรษะ: false, fever: true });
    const member = due(dosage, days.slice(1), seesDizziness);
    due(dosage, days, noDizziness);
    const graph = member.syntax?.instructionGraph;
    expect(graph?.actions.map(action => [action.predicate.lemma, action.polarity]))
      .toEqual([["take", "negate"], ["call", polarity]]);
    expect(graph?.relations?.filter(relation => relation.kind === "if").map(relation => relation.toActionIndex))
      .toEqual([0]);
  }
});
