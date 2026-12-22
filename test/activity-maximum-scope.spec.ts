import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  projectCanonicalCourse, toFhirR5Dosages
} from "../src";

describe("Activity Maximum boundaries", () => {
  const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 3 };
  const views = (parsed: ReturnType<typeof parseSig>) => [
    parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)
  ];

  it.each([
    ["Take 1 tablet before dental procedure max 2 tablets per day", "before dental procedure"],
    ["Take 1 tablet after oral surgery, max 2 tablets per day", "after oral surgery"],
    ["Take 1 tablet 30 minutes before a dental procedure max 2 tablets per day", "30 minutes before a dental procedure"],
    ["Take 1 tablet 30 minutes before dialysis max 2 tablets per day", "30 minutes before dialysis"],
    ["Take 1 tablet before driving max 2 tablets per day", "before driving"],
    ["กิน 1 เม็ด ก่อน ทำฟัน ไม่เกิน 2 เม็ด ต่อวัน", "before ทำฟัน"]
  ])("keeps the Amount and one separate medication limit in %s", (source, phrase) => {
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.schedule?.maxDosePerPeriod).toEqual([{ amount: 2, unit: "tab", period: 1, periodUnit: "d" }]);
    for (const original of views(parsed)) {
      const input = JSON.parse(JSON.stringify(original)), before = JSON.stringify(input);
      const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].route?.text).toBe("by mouth");
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].maxDosePerPeriod).toMatchObject([{ numerator: { value: 2, unit: "tab" },
        denominator: { value: 1, code: "d" } }]);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.split(phrase)).toHaveLength(2);
      expect(en.match(/max\w*/giu)).toEqual(["maximum"]);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.split("สูงสุด 2 เม็ดต่อ 1 วัน")).toHaveLength(2);
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps an occurrence window out of the dose and start time", () => {
    const parsed = parseSig("Take 1 tablet before dental procedure max 2 doses in 24 hours");
    expect(parsed.meta.canonical.clauses[0].schedule?.occurrenceCap).toMatchObject({ max: 2, period: 24, periodUnit: "h" });
    for (const original of views(parsed)) {
      const input = JSON.parse(JSON.stringify(original));
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.syntax?.instructionGraph?.actions[0].args).toContainEqual(expect.objectContaining({
        role: "activity", relation: "before", text: "dental procedure"
      }));
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 6, unit: "tab", quantityKind: "maximum" });
    }
  });

  it("keeps the complete provider nominal and distinguishes a separate maximum", () => {
    const prefix = "care review", whole = prefix + " max 2 tablets per day";
    for (const text of [prefix, whole]) {
      const parsed = parseSig("Take 1 tablet before " + whole, { instructionConceptMap: {
        [text]: { code: "care-review", display: text, role: AdviceArgumentRole.Activity }
      } });
      const schedule = parsed.meta.canonical.clauses[0].schedule!;
      expect(schedule.activityTiming).toMatchObject([{ relation: "before", activity: { text } }]);
      if (text === whole) expect(schedule.maxDosePerPeriod).toBeUndefined();
      else expect(schedule.maxDosePerPeriod).toMatchObject([{ amount: 2, unit: "tab", period: 1, periodUnit: "d" }]);
    }
  });

  it.each([
    ["Take 1 tablet after urination up to 3 times", "urination up to 3 times", undefined],
    ["Take 1 tablet after urination max 3 doses", "urination", 3]
  ])("distinguishes an Activity qualifier from a medication limit: %s", (source, activity, countMax) => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const original of views(parsed)) {
      const input = JSON.parse(JSON.stringify(original));
      const course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const output = projectCanonicalCourse(course).fhir[0];
      expect(output.timing?.repeat?.countMax).toBe(countMax);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("after " + activity);
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  });

  it("keeps a comparative episode count with an open predicate", () => {
    const parsed = parseSig("Take 1 tablet after urination up to 3 times");
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.schedule?.countMax).toBeUndefined();
    expect(clause.instructionGraph?.actions[0].args).toContainEqual(expect.objectContaining({
      role: "activity", relation: "after", text: "urination up to 3 times"
    }));
  });
});
