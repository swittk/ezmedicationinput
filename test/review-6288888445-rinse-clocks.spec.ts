import { describe, expect, it } from "vitest";

import { AdviceArgumentRole, AdviceRelation, FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL626347 elapsed procedure clock ownership", () => {
  it("I06 retains every relative rinse clock without converting it to an absolute administration time", () => {
    const rows = [
      { source: "Rinse 10 mL for 30 seconds twice daily before 8 am and before 8 pm",
        times: ["08:00:00", "20:00:00"], text: ["8 am", "8 pm"] },
      { source: "Rinse 10 mL for 30 seconds twice daily before 8 am",
        times: ["08:00:00"], text: ["8 am"] }
    ];
    for (const row of rows) {
      const parsed = parseSig(row.source), original = structuredClone(parsed);
      expect(parsed.warnings).toStrictEqual([]);
      for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(1);
        expect(course.stages[0].administrations).toHaveLength(1);
        const member = course.stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(member.schedule?.recurrence?.clocks).toBeUndefined();
        const actions = member.syntax?.instructionGraph?.actions;
        expect(actions).toHaveLength(1);
        expect(actions?.[0].predicate.lemma).toBe("rinse");
        const args = actions![0].args;
        expect(args.filter(argument => argument.role === AdviceArgumentRole.Duration))
          .toMatchObject([{ text: "for 30 seconds", relation: AdviceRelation.For, quantity: { value: 30, unit: "s" } }]);
        const times = args.filter(argument => argument.role === AdviceArgumentRole.Time);
        expect(times.map(argument => ({ text: argument.text, normalized: argument.normalized, relation: argument.relation })))
          .toStrictEqual(row.times.map((normalized, index) => ({ text: row.text[index], normalized, relation: AdviceRelation.Before })));
        for (const time of times) {
          expect(time.span).toBeDefined();
          expect(row.source.slice(time.span!.start, time.span!.end)).toBe(time.text);
        }
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toContain("Rinse 10 mL for 30 seconds");
        expect(en).toContain("twice daily");
        expect(th).toContain("30 วินาที");
        expect(th).toContain("วันละ 2 ครั้ง");
        expect(en).toContain(row.times.map(time => "before " + time).join(" and "));
        expect(th.replace(/\s+/gu, "")).toContain(row.times.map(time => "ก่อน" + time).join("และ"));
        if (row.times.length === 1) {
          expect(en).not.toContain("20:00");
          expect(th).not.toContain("20:00");
        }
        expect(course.instruction).toBe(row.source);
        expect(input).toStrictEqual(before);
      }
      expect(parsed).toStrictEqual(original);
    }
    // Only an unqualified BID instruction is evidence of the exact default clocks.
    const plain = parseSig("Rinse 10 mL for 30 seconds twice daily"), originalPlain = structuredClone(plain);
    expect(plain.warnings).toStrictEqual([]);
    for (const input of [plain.meta.canonical.course!, fresh(toFhirR5Dosages(plain.fhir, plain.course)), fresh(plain.fhirNext)]) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(member.syntax!.instructionGraph!.actions[0].args.filter(arg => arg.role === AdviceArgumentRole.Time))
        .toStrictEqual([]);
      for (const [clocks, expected] of [
        [["08:00", "20:00"], ["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
          "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"]],
        [["07:00", "19:00"], ["2027-01-01T07:00:00+00:00", "2027-01-01T19:00:00+00:00",
          "2027-01-02T07:00:00+00:00", "2027-01-02T19:00:00+00:00"]]
      ]) {
        const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
          timeZone: "UTC", limit: 4,
          frequencyDefaults: { byCode: { BID: clocks }, byFrequency: { "freq:2/d": clocks } } };
        expect(nextDueDoses(input, options)).toStrictEqual(expected);
        const detailed = nextDueDosesDetailed(input, options);
        expect(detailed.map(dose => dose.time)).toStrictEqual(expected);
        for (const dose of detailed)
          expect(dose.administration.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toStrictEqual({ totalUnits: 40, unit: "mL", quantityKind: "scheduled" });
      }
      expect(input).toStrictEqual(before);
    }
    expect(plain).toStrictEqual(originalPlain);
  });
});
