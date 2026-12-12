import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse,
  type MedicationConditionEvaluator, nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "07:15" },
  durationValue: 7, durationUnit: FhirPeriodUnit.Day, limit: 2 };
const monday = "2027-01-04T07:15:00+00:00", friday = "2027-01-08T08:00:00+00:00";
const inWeek = (time: string) => time < "2027-01-11";
const lead = "Pour 2 mL into your palm and rub onto your scalp in the morning on Monday ";

function views(source: string) {
  const r = parseSig(source, { locale: "en" });
  expect(r.meta.leftoverText).toBeFalsy();
  const forms = [r.meta.canonical.course!, r.fhir, r.fhirNext, toFhirR5Dosages(r.fhir, r.course),
    toFhirR5Dosages(r.fhirNext)].map(v => JSON.parse(JSON.stringify(v)) as typeof v);
  for (const form of forms) {
    const members = importCanonicalCourse(form).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    for (const m of members) {
      expect(m.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
      expect(m.syntax?.site?.text).toBe("scalp");
      expect(m.method?.text).toBe("Rub");
      const actions = m.syntax?.instructionGraph?.actions;
      expect(actions?.[0].args.find(a => a.role === "destination")?.text).toBe("your palm");
      expect(actions?.[1].args.find(a => a.role === "site")?.text).toBe("your scalp");
    }
  }
  return { forms, warnings: r.warnings };
}

it("retains both applications and reports an unallocated weekday restriction", () => {
  const { forms, warnings } = views(lead + "and at 08:00 on Friday. Hold on Thursday if pulse <60.");
  expect(warnings).toContainEqual(expect.stringMatching(/unresolved medication-condition target/i));
  for (const dosage of forms) {
    const before = JSON.stringify(dosage);
    const observed: string[] = [];
    const evaluateCondition: MedicationConditionEvaluator = (condition, time) => {
      observed.push(time);
      return evaluateMedicationCondition(condition, { pulse: 50 });
    };
    const query = { ...week, evaluateCondition };
    expect(nextDueDoses(dosage, query)).toEqual([monday, friday]);
    expect(nextDueDosesDetailed(dosage, query).map(r => r.time)).toEqual([monday, friday]);
    expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({ totalUnits: 4, unit: "mL" });
    expect(observed).toEqual([]);
    expect(JSON.stringify(dosage)).toBe(before);
  }
});

it.each([".", ",", ""])("restricts only the selected alternative across delimiter '%s'", mark => {
  const { forms, warnings } = views(lead + "or at 08:00 on Friday" + mark + " Hold on Friday if pulse <60.");
  expect(warnings).toEqual([]);
  for (const dosage of forms) {
    const before = JSON.stringify(dosage);
    const [first, second] = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations).map(m => m.choice!);
    expect(first.groupId).toBe(second.groupId);
    expect(first.branchId).not.toBe(second.branchId);
    expect(() => nextDueDoses(dosage, week)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const choice of [first, second]) for (const pulse of [50, 65, undefined]) {
      const observed: string[] = [];
      const evaluateCondition: MedicationConditionEvaluator = (condition, time) => {
        if (inWeek(time)) observed.push(time);
        return evaluateMedicationCondition(condition, !inWeek(time) ? { pulse: 65 } : pulse === undefined ? {} : { pulse });
      };
      const query = { ...week, evaluateCondition, alternativeChoices: { [choice.groupId]: choice.branchId } };
      const expected = choice === first ? [monday] : pulse === 65 ? [friday] : [];
      expect(nextDueDoses(dosage, query).filter(inWeek)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, query).map(r => r.time).filter(inWeek)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(2 * expected.length);
      expect(observed).toEqual(choice === first ? [] : [friday, friday, friday]);
    }
    expect(JSON.stringify(dosage)).toBe(before);
  }
});
