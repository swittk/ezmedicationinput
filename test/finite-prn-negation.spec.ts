import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, parseSig, parseSigAsync,
  toFhirR5Dosages } from "../src";
import { getAdviceLocaleAdapter, registerAdviceLocaleAdapter } from "../src/advice-locale-adapter";
import { conditionNegationPrefixLength, medicationConditionLexicalFeatures } from "../src/medication-condition";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day };
function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["you have no nausea", "nausea"],
  ["there is no relief", "relief"],
  ["there are no side effects", "side effects"],
  ["the patient has no fever", "fever"],
  ["you experience no vomiting", "vomiting"],
  ["the patient has no severe pain", "severe pain"]
])("composes the finite state lead with the negative predicate in %s", (reason, operand) => {
  const source = "Take 1 tablet every 6 hours if " + reason;
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const v of views(p)) {
    const row = importCanonicalCourse(v).stages[0].administrations[0];
    const item = row.syntax?.prn?.reasons?.[0];
    expect(item?.text).toBe(reason);
    expect(item?.coding).toBeUndefined();
    expect(item?.predicate).toMatchObject({ operator: "not", text: reason,
      span: { start: source.indexOf(reason), end: source.length }, operands: [
        { role: "condition", text: operand, span: { start: source.lastIndexOf(operand), end: source.length } }
      ] });
    expect(row.syntax?.instructionGraph?.actions).toBeUndefined();
    expect(row.asNeeded).toBe(true);
    expect(row.predicate).toBeUndefined();
    expect(row.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" })).toContain("if " + reason);
    expect(calculateTotalUnits({ ...query, dosage: v }).totalUnits).toBe(28);
  }
});

it("keeps each finite negative condition inside its own conjunct", () => {
  const reason = "you experience no nausea and there is no pain";
  const source = "Take 1 tablet every 6 hours if " + reason;
  for (const v of views(parseSig(source))) {
    const item = importCanonicalCourse(v).stages[0].administrations[0].syntax?.prn?.reasons?.[0];
    expect(item?.coding).toBeUndefined();
    expect(item?.conjunction).toMatchObject({ operator: "all", text: reason, operands: [
      { operator: "not", text: "you experience no nausea", operands: [{ text: "nausea" }] },
      { operator: "not", text: "there is no pain", operands: [{ text: "pain" }] }
    ] });
    expect(calculateTotalUnits({ ...query, dosage: v }).totalUnits).toBe(28);
  }
});

it.each(["stateLeads", "registeredStateLeads"] as const)("composes a provider's %s with its existing negation grammar", async field => {
  const base = getAdviceLocaleAdapter("en"), locale = "qf-finite-prn-negation";
  registerAdviceLocaleAdapter({ ...base, locale, medicationConditions: {
    ...base.medicationConditions!, [field]: [/^patient exhibits\s+/giu]
  } });
  const reason = "patient exhibits no severe Koryl", source = "Take 1 tablet every 6 hours if " + reason;
  for (const p of [parseSig(source, { locale }), await parseSigAsync(source, { locale })]) for (const v of views(p)) {
    const item = importCanonicalCourse(v).stages[0].administrations[0].syntax?.prn?.reasons?.[0];
    expect(item?.coding).toBeUndefined();
    expect(item?.predicate).toMatchObject({ operator: "not", text: reason,
      operands: [{ role: "condition", text: "severe Koryl" }] });
    const predicate = item?.predicate;
    if (predicate && "operator" in predicate) {
      const leaf = predicate.operands[0];
      expect("role" in leaf ? leaf.coding : undefined).toBeUndefined();
    }
    expect(calculateTotalUnits({ ...query, dosage: v }).totalUnits).toBe(28);
  }
});

it.each([
  "no more than 3",
  "not less than 3 mmHg",
  "you have no more than 3",
  "there are not less than 3 mmHg",
  "ไม่เกิน 3"
])("keeps a complete registered numeric comparison outside predicate negation in %s", source => {
  expect(conditionNegationPrefixLength(source)).toBeUndefined();
});

it.each([
  ["no more than 2 doses were taken today", "more than 2 doses were taken today"],
  ["you have no more than 3 episodes in the past 24 hours", "more than 3 episodes in the past 24 hours"],
  ["not less than 3 episodes in the past 24 hours", "less than 3 episodes in the past 24 hours"],
  ["ไม่เกิน 3 ครั้งใน 24 ชั่วโมงที่ผ่านมา", "เกิน 3 ครั้งใน 24 ชั่วโมงที่ผ่านมา"]
])("preserves a negated complete history predicate whose comparison remains unencoded in %s", (source, body) => {
  expect(conditionNegationPrefixLength(source)).toBe(source.indexOf(body));
});

it("keeps comparison-connector metadata separate from negation admission and preserves its cursor", () => {
  const comparisonOperator = /no/giu;
  const lexicon = { ...medicationConditionLexicalFeatures("en"), comparisonOperator };
  comparisonOperator.lastIndex = 7;
  for (const source of ["no severe pain", "you have no severe pain"]) {
    expect(conditionNegationPrefixLength(source, lexicon)).toBe(source.indexOf("severe pain"));
    expect(comparisonOperator.lastIndex).toBe(7);
  }
  expect(conditionNegationPrefixLength("no more than 3 mmHg", lexicon)).toBeUndefined();
  expect(comparisonOperator.lastIndex).toBe(7);
});

it("keeps a finite retrospective comparison out of the medication limits", () => {
  const text = "you have no more than 3 episodes in the past 24 hours";
  for (const v of views(parseSig("Take 1 tablet every 6 hours if " + text))) {
    const row = importCanonicalCourse(v).stages[0].administrations[0], reason = row.syntax?.prn?.reasons?.[0];
    expect(reason?.text).toBe(text);
    expect(reason?.coding).toBeUndefined();
    expect(reason?.predicate).toMatchObject({ operator: "not", text,
      operands: [{ role: "condition", text: "more than 3 episodes in the past 24 hours" }] });
    expect(row.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(calculateTotalUnits({ ...query, dosage: v }).totalUnits).toBe(28);
  }
});
