import { describe, expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, formatSig, importCanonicalCourse, parseSig,
  projectCanonicalCourse } from "../src";

describe("explicit quantified ocular withholding target", () => {
  it("withholds the named right-eye dose and preserves the opposite-eye regimen in fresh views", () => {
    const source = "Instill 1 drop OD BID and 1 drop OS BID for 5 days. If eye pain, hold 1 drop OD.";
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      const right = members.find(member => member.target?.coding?.some(coding => coding.code === "1290032005"));
      const left = members.find(member => member.target?.coding?.some(coding => coding.code === "1290031003"));
      expect(right?.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "eye pain" } });
      expect(left?.predicate).toBeUndefined();
      expect(right?.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(left?.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      for (const row of projectCanonicalCourse(course).fhir)
        expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "drop" });
      for (const painful of [true, false])
        expect(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", durationValue: 5, durationUnit: "d",
          evaluateCondition: condition => evaluateMedicationCondition(condition, { "eye pain": painful, pain: painful })
        })).toMatchObject({ totalUnits: painful ? 10 : 20, unit: "drop" });
      expect(course.instruction).toBe(source);
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(english).toContain("right eye");
      expect(english).toContain("left eye");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
  it.each([
    ["hold 1 drop in the right eye", false],
    ["hold 2 drops OD", true],
  ] as const)("requires agreement with the authored amount and site: %s", (directive, unresolved) => {
    const parsed = parseSig("Instill 1 drop OD BID and 1 drop OS BID for 5 days. If eye pain, " + directive + ".");
    const warning = "Unresolved medication-condition target: confirm which administration the instruction refers to.";
    expect(parsed.warnings.filter(value => value === warning)).toHaveLength(unresolved ? 1 : 0);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      for (const member of members) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
        expect(Boolean(member.predicate)).toBe(!unresolved && member.target?.text === "right eye");
      }
      for (const painful of [true, false]) {
        const supply = () => calculateTotalUnits({ dosage: input, orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", durationValue: 5, durationUnit: "d",
          evaluateCondition: condition => evaluateMedicationCondition(condition, { "eye pain": painful })
        });
        if (unresolved && painful) {
          expect(supply).toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
        } else expect(supply()).toMatchObject({ totalUnits: painful ? 10 : 20, unit: "drop" });
      }
    }
  });

  it.each(["Hold OD", "Hold 1 drop OD"])("does not infer a withholding regimen from standalone %s", source => {
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.every(member => !member.amounts?.length && !member.schedule && !member.predicate)).toBe(true);
      expect(members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .some(action => action.predicate.semanticClass === "withhold-administration")).toBe(false);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("keeps a systemic OD abbreviation as the daily medication cadence", () => {
    const parsed = parseSig("Take 1 tablet OD"), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(members[0].target).toBeUndefined();
      expect(projectCanonicalCourse(course).fhir[0].doseAndRate?.[0]?.doseQuantity)
        .toMatchObject({ value: 1, unit: "tab" });
      expect(course.instruction).toBe("Take 1 tablet OD");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});
