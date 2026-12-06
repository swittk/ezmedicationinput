import { describe, expect, it } from "vitest";
import {
  AdviceModality, AdviceRelation, calculateTotalUnits, evaluateMedicationCondition, formatSig,
  importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages
} from "../src/index";

describe("conditional administration daughter order", () => {
  it.each([
    { source: "เมื่อมีอาการ ควรกิน ก่อนอาหารเย็น วันละ 1 เม็ด", locale: "th",
      repeat: { frequency: 1, period: 1, periodUnit: "d", when: ["ACV"] } },
    { source: "when in pain should take before dinner daily 1 tablet", locale: "en",
      repeat: { frequency: 1, period: 1, periodUnit: "d", when: ["ACV"] } },
    { source: "if pain should take before dinner every 6 hours 1 tablet", locale: "en",
      repeat: { period: 6, periodUnit: "h", when: ["ACV"] } }
  ])("retains a modal administration when its cadence and dose follow its Time: $source", fixture => {
    const parsed = parseSig(fixture.source, { locale: fixture.locale }), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].method?.coding?.[0].code).toBe("738990001");
      expect(rows[0].route?.coding?.[0].code).toBe("26643006");
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].timing?.repeat).toMatchObject(fixture.repeat);
      expect(rows[0].asNeeded).toBe(true);
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.actions.find(frame => frame.predicate.lemma === "take")?.modality).toBe(AdviceModality.Should);
      if (fixture.locale === "th")
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toBe("ควรรับประทานครั้งละ 1 เม็ด วันละครั้ง ก่อนอาหารเย็น ใช้เมื่อมีอาการ.");
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { source: "You should take 1 tablet daily at bedtime.", locale: "en", guarded: false },
    { source: "ควรกิน 1 เม็ด ก่อนนอน วันละครั้ง", locale: "th", guarded: false },
    { source: "Only if SBP > 160, you should take 1 tablet at bedtime.", locale: "en", guarded: true }
  ])("retains the adjacent modal dose and bedtime eligibility: $source", fixture => {
    const options = { locale: fixture.locale }, optionsBefore = JSON.stringify(options);
    const parsed = parseSig(fixture.source, options), original = JSON.stringify(parsed);
    const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
      timeZone: "UTC", limit: 2, eventClock: { HS: "22:00" } };
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.anchors).toEqual(["HS"]);
      expect(member.syntax?.instructionGraph?.actions.find(frame => frame.predicate.lemma === "take")?.modality)
        .toBe(AdviceModality.Should);
      if (fixture.guarded)
        expect(member.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160 });
      else expect(member.predicate).toBeUndefined();
      for (const sbp of [150, 170]) {
        const context = { ...query, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { sbp }) };
        const eligible = !fixture.guarded || sbp > 160;
        expect(nextDueDoses(input, context)).toEqual(eligible
          ? ["2027-01-01T22:00:00+00:00", "2027-01-02T22:00:00+00:00"] : []);
        expect(calculateTotalUnits({ dosage: input, ...context, durationValue: 3, durationUnit: "d" }))
          .toMatchObject({ totalUnits: eligible ? 3 : 0, unit: "tab", quantityKind: "scheduled" });
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
    expect(JSON.stringify(options)).toBe(optionsBefore);
  });

  it("keeps the same undosed modal and Time under its condition", () => {
    const source = "เมื่อมีอาการ ควรกิน ก่อนอาหารเย็น";
    const parsed = parseSig(source, { locale: "th" });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0], row = projectCanonicalCourse(course).fhir[0];
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(row.asNeeded).not.toBe(true);
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions.find(frame => frame.predicate.lemma === "take"))
        .toMatchObject({ modality: AdviceModality.Should, relation: AdviceRelation.Before });
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "when" }));
      expect(nextDueDoses(input, {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2
      })).toEqual([]);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("does not borrow the standing dose for a later undosed counseling directive", () => {
    const source = "Take 1 tablet daily; if nausea, should take with food daily";
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(row.timing?.repeat?.when).toBeUndefined();
      expect(row.asNeeded).not.toBe(true);
      expect(course.stages[0].administrations[0].syntax?.instructionGraph?.relations)
        .toContainEqual(expect.objectContaining({ kind: "if" }));
      expect(nextDueDoses(input, {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2,
        frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }
      })).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});
