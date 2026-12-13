import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit,
  formatSig, hasUntranslatedText, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import type { MedicationCondition } from "../src/types";

function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext];
}

describe("selected wording on a withholding state", () => {
  it.each([
    ["Take 1 tablet daily. Do not take if needed.", "needed", "needed", "needed", "จำเป็น"],
    ["กิน 1 เม็ดทุกเช้า ห้ามกินถ้าจำเป็น", "จำเป็น", "needed", "needed", "จำเป็น"],
    ["Take 1 tablet daily. Do not take if Zorbix.", "zorbix", "test-state", "zorbix", "ซอร์บิกซ์"]
  ])("keeps the observation key and localizes the selected concept in %s", (source, name, conceptId, en, th) => {
    const p = parseSig(source, conceptId === "test-state" ? { instructionConceptMap: {
      Zorbix: { code: "test-state", display: "Zorbix", role: AdviceArgumentRole.Condition,
        i18n: { th: "ซอร์บิกซ์" } }
    } } : undefined);
    for (const view of views(p)) {
      const input = structuredClone(view);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "not", condition: {
        kind: "state", name, expected: true, wording: { conceptId, i18n: { th } }
      } });
      expect(member.asNeeded).toBeFalsy();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain("unless " + en);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("เว้นแต่ " + th);
      for (const active of [true, false]) {
        const from = "2027-01-01T00:00:00Z";
        const query = { orderedAt: from, from, timeZone: "UTC", limit: 1,
          durationValue: 1, durationUnit: FhirPeriodUnit.Day,
          evaluateCondition: (condition: MedicationCondition) => evaluateMedicationCondition(condition, { [name]: active }) };
        expect(nextDueDoses(input, query)).toHaveLength(active ? 0 : 1);
        expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(active ? 0 : 1);
      }
      expect(input).toEqual(view);
    }
  });

  it("keeps both authored omissions with one eligibility predicate on the selected site", () => {
    const choice = "instill 1 drop in both eyes at 06:00 or instill 2 drops in both eyes at 07:00";
    const hold = "if eye pain, omit the right eye at 07:00 if needed";
    const p = parseSig([choice, hold, hold].join("; ") + ".");
    for (const input of views(p)) {
      const rows = importCanonicalCourse(structuredClone(input)).stages[0].administrations;
      const affected = rows.filter(row => row.predicate);
      expect(affected).toHaveLength(1);
      expect(affected[0].predicate).toMatchObject({ kind: "not", condition: { kind: "all", conditions: [
        { kind: "state", name: "eye pain" }, { kind: "state", name: "needed", wording: { conceptId: "needed" } }
      ] } });
      expect(affected[0].syntax?.instructionGraph?.actions).toHaveLength(2);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.split("เว้นแต่ ปวดตา และ จำเป็น")).toHaveLength(2);
      expect(th.split("ถ้าจำเป็น")).toHaveLength(3);
    }
  });
});

it.each(["Do not take", "Hold dose"])("keeps a clinic's complete finding in both %s projections", action => {
  const text = "Zorbix persists", coding = { system: "urn:clinic", code: "zp" };
  const p = parseSig("Take 1 tablet daily. " + action + " if " + text + ".", {
    symptomMap: { [text]: { text, coding, i18n: { th: "อาการพิเศษยังอยู่" } } }
  });
  for (const view of views(p)) {
    const input = structuredClone(view);
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state",
      name: "zorbix persists", finding: coding, wording: { text, coding, i18n: { th: "อาการพิเศษยังอยู่" } } } });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(th).toContain("เว้นแต่ อาการพิเศษยังอยู่");
    expect(th.toLowerCase()).not.toContain("zorbix");
    expect(hasUntranslatedText(input, "th")).toBe(false);
    expect(input).toEqual(view);
  }
});

it("uses the selected finite clinic phrase beside a separately marked sibling", () => {
  const text = "Zorbix";
  const p = parseSig("Take 1 tablet daily. Do not take if rash or if " + text + ".", {
    symptomMap: { [text]: { text, coding: { system: "urn:clinic", code: "z" },
      i18n: { th: "อาการพิเศษ" }, conditionI18n: { th: "มีอาการพิเศษ" } } }
  });
  for (const input of views(p)) {
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(th).toContain("เว้นแต่ มีผื่น หรือ มีอาการพิเศษ");
    expect(hasUntranslatedText(input, "th")).toBe(false);
  }
});

it("does not borrow a different dictionary's translation for the observation", () => {
  const text = "Zorbix", coding = { system: "urn:other", code: "oy" };
  const p = parseSig("Take 1 tablet daily. Do not take if Zorbix.", {
    symptomMap: { [text]: { text, coding: { system: "urn:clinic", code: "z" }, i18n: { th: "อาการพิเศษ" } } },
    prnReasonMap: { [text]: { text, coding, i18n: { th: "ข้อมูลอื่น" } } }
  });
  for (const input of views(p)) {
    const predicate = importCanonicalCourse(input).stages[0].administrations[0].predicate;
    expect(predicate).toMatchObject({ kind: "not", condition: { name: "zorbix", finding: coding } });
    expect(predicate).not.toHaveProperty("condition.wording");
    expect(hasUntranslatedText(input, "th")).toBe(true);
  }
});

const localState = { Zorbix: { text: "Zorbix", coding: { system: "urn:clinic", code: "z" },
  i18n: { th: "อาการพิเศษ" }, conditionI18n: { th: "มีอาการพิเศษ" } } };

it.each(["Do not take", "Hold", "Hold dose", "Skip dose"])(
  "renders one decision for the same clinic finding on an exported %s", action => {
    const p = parseSig("Take 1 tablet daily. " + action + " if Zorbix.", { locale: "en", symptomMap: localState });
    for (const original of views(p)) {
      const input = structuredClone(original);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.relations).toMatchObject([{ kind: "if", targetBindingComplete: true }]);
      const label = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(label).toContain("เว้นแต่ มีอาการพิเศษ");
      expect(label.split("มีอาการพิเศษ")).toHaveLength(2);
      expect(input).toEqual(original);
    }
  });

it.each(["Do not take", "Hold dose"])("keeps a separately supplied clinic instruction with %s", action => {
  const p = parseSig("Take 1 tablet daily. " + action + " if Zorbix.", { locale: "en", symptomMap: localState });
  for (const view of [toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const course = importCanonicalCourse(structuredClone(view));
    const row = course.stages[0].administrations[0].syntax!.additionalInstructions![0];
    const extra = " และแจ้งแพทย์ทันที";
    row.i18n = { th: row.i18n!.th + extra };
    const label = formatSig(course, "long", { locale: "th", realizationMode: "normalized" });
    expect(label).toContain("เว้นแต่ มีอาการพิเศษ");
    expect(label.split(extra.trim())).toHaveLength(2);
  }
});
