import { describe, expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";
import { FhirPeriodUnit, type MedicationCondition } from "../src/types";

const infusion = "infuse saline at 100 mL/hr over 2 hours";
const query = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-02T00:00:00Z", timeZone: "UTC",
  limit: 3, durationValue: 1, durationUnit: FhirPeriodUnit.Day };

function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext];
}

describe("fronted condition with an event before the measured administration", () => {
  it.each(["If dizzy after meals ", "If dizzy after meals, ", "ถ้าเวียนศีรษะหลังอาหาร, "])(
    "keeps %s as optional meal opportunities, including their maximum supply", lead => {
      const source = lead + infusion;
      for (const view of views(parseSig(source))) {
        const course = importCanonicalCourse(view);
        expect(course.instruction).toBe(source);
        expect(course.stages).toHaveLength(1);
        expect(course.stages[0].administrations).toHaveLength(1);
        const m = course.stages[0].administrations[0];
        expect(m.asNeeded).toBe(true);
        expect(m.syntax?.prn?.reasons).toMatchObject([{ coding: { code: "404640003" } }]);
        expect(m.schedule?.recurrence).toMatchObject({ anchors: ["PC"], occurrenceDuration: 2, occurrenceDurationUnit: "h" });
        expect(m.amounts).toMatchObject([{ rate: { value: 100, unit: "mL/h" } }]);
        const times = nextDueDosesDetailed(view, query);
        expect(times.map(t => t.time)).toEqual(["2027-01-02T08:30:00+00:00",
          "2027-01-02T13:00:00+00:00", "2027-01-02T19:00:00+00:00"]);
        for (const time of times) expect(time.asNeeded).toBe(true);
        expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 600, quantityKind: "maximum" });
        const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
        expect(en).toContain("after meals");
        expect(en).toContain("as needed for dizziness");
        expect(en).toMatch(/saline/i);
        const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
        expect(th).toContain("หลังอาหาร");
        expect(th).toContain("เมื่อเวียนศีรษะ");
      }
    });

  it.each([" ", ", "])("keeps the comparison as the predicate and never detaches its number with %j", join => {
    const source = "If SBP < 90 after meals" + join + infusion + ".";
    for (const view of views(parseSig(source))) {
      const course = importCanonicalCourse(view);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const m = course.stages[0].administrations[0];
      expect(m.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "lt", value: 90 });
      expect(m.asNeeded).not.toBe(true);
      expect(m.schedule?.recurrence?.anchors).toEqual(["PC"]);
      for (const sbp of [80, 90, 100]) {
        const opts = { ...query, evaluateCondition: (c: MedicationCondition) => evaluateMedicationCondition(c, { sbp }) };
        const times = nextDueDosesDetailed(view, opts);
        expect(times).toHaveLength(sbp < 90 ? 3 : 0);
        for (const time of times) expect(time.condition).toBe("evaluated");
        expect(calculateTotalUnits({ ...opts, dosage: view }).totalUnits).toBe(sbp < 90 ? 600 : 0);
      }
    }
  });

  it("leaves an incomplete infusion quantity unresolved for a configured indication", () => {
    const coding = { code: "z1", system: "urn:clinic" };
    const p = parseSig("If Zorbix after meals, infuse saline at 100 mL/hr", { symptomMap: {
      zorbix: { text: "Zorbix", coding, i18n: { th: "อาการพิเศษ" } }
    } });
    for (const view of views(p)) {
      const m = importCanonicalCourse(view).stages[0].administrations[0];
      expect(m.asNeeded).toBe(true);
      expect(m.syntax?.prn?.reasons).toMatchObject([{ coding }]);
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toContain("อาการพิเศษ");
      expect(() => calculateTotalUnits({ ...query, dosage: view }))
        .toThrowError(expect.objectContaining({ code: "infusion-duration-required" }));
    }
  });

  it("keeps a postfix condition with its preceding tablet and out of the next infusion", () => {
    for (const view of views(parseSig("Take 1 tablet if dizzy after meals, " + infusion))) {
      const members = importCanonicalCourse(view).stages[0].administrations;
      expect(members[0].asNeeded).toBe(true);
      expect(members[0].schedule?.recurrence?.anchors).toEqual(["PC"]);
      const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("1 tablet orally after meals as needed for dizziness");
      expect(en).not.toMatch(/infuse the medication orally/i);
    }
  });
});

describe("a local meal, condition, and expressly measured infusion rate", () => {
  const body = "infuse saline at 50 mL/hr over 3 hours";
  function fresh(source: string) {
    const p = parseSig(source);
    return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
      .map(value => importCanonicalCourse(JSON.parse(JSON.stringify(value))));
  }
  it.each(["If dizzy before breakfast, ", "ถ้าเวียนศีรษะก่อนอาหารเช้า, "])(
    "keeps only the one authored optional opportunity for %s", prefix => {
      for (const view of fresh(prefix + body)) {
        const m = view.stages[0].administrations[0];
        expect(m.amounts).toMatchObject([{ rate: { value: 50, unit: "mL/h" } }]);
        expect(m.schedule?.recurrence).toMatchObject({ anchors: ["ACM"], occurrenceDuration: 3 });
        expect(m.asNeeded).toBe(true);
        expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({
          totalUnits: 150, unit: "mL", quantityKind: "maximum" });
      }
    });
  it("retains the actual comparator rather than converting it into a PRN opportunity", () => {
    for (const dosage of fresh("If SBP < 100 before breakfast, " + body + ".")) {
      const member = dosage.stages[0].administrations[0];
      expect(member.asNeeded).not.toBe(true);
      expect(member.predicate).toMatchObject({ name: "sbp", operation: "lt", value: 100 });
      for (const sbp of [99, 100]) {
        const options = { ...query, evaluateCondition: (condition: MedicationCondition) =>
          evaluateMedicationCondition(condition, { sbp }) };
        expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(sbp < 100 ? 150 : 0);
      }
    }
  });
  it("does not administer a rate inside an explicit prohibition", () => {
    for (const view of fresh("If dizzy before breakfast, do not " + body)) {
      expect(nextDueDosesDetailed(view, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: view }))
        .toThrowError(expect.objectContaining({ code: "missing-dose" }));
    }
  });
  it("keeps a postfix tablet indication out of a separately measured infusion", () => {
    for (const view of fresh("Take 1 tablet if dizzy after meals, " + body)) {
      const [pill, infusion] = view.stages[0].administrations;
      expect(pill.asNeeded).toBe(true);
      expect(pill.schedule?.recurrence?.anchors).toEqual(["PC"]);
      expect(infusion.amounts).toMatchObject([{ rate: { value: 50, unit: "mL/h" } }]);
      expect(infusion.asNeeded).not.toBe(true);
      expect(infusion.schedule?.recurrence?.anchors).toBeUndefined();
    }
  });
});
