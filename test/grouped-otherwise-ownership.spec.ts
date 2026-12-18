import { expect, it } from "vitest";
import { evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 2,
  durationUnit: FhirPeriodUnit.Day, limit: 2 };

it.each([
  "otherwise take 1 tablet at 08:00 and take 2 tablets at 20:00",
  "otherwise 1 tablet at 08:00 and 2 tablets at 20:00",
])("retains both measured members inside %s", consequent => {
  const parsed = parseSig("Take 3 tablets at 12:00 only if SBP > 100; " + consequent);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const format of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhirNext), parsed.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(format));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([3, 1, 2]);
    const [positive, negative, second] = rows.map(row => row.choice!);
    expect(negative.groupId).toBe(positive.groupId);
    expect(negative.branchId).not.toBe(positive.branchId);
    expect(second.branchId).toBe(negative.branchId);
    expect(nextDueFor(115, positive.branchId)).toEqual([["12:00", 3], ["12:00", 3]]);
    expect(nextDueFor(95, negative.branchId)).toEqual([["08:00", 1], ["20:00", 2]]);
    expect(nextDueFor(115, negative.branchId)).toEqual([]);
    expect(nextDueFor(95, positive.branchId)).toEqual([]);
    expect(nextDueFor(undefined, positive.branchId)).toEqual([]);
    expect(nextDueFor(undefined, negative.branchId)).toEqual([]);

    function nextDueFor(sbp: number | undefined, branchId: string) {
      return nextDueDosesDetailed(wire, { ...query, alternativeChoices: { [positive.groupId]: branchId },
        evaluateCondition: condition => evaluateMedicationCondition(condition, { sbp })
      }).map(dose => [dose.time.slice(11, 16), dose.administration.amounts?.[0]?.quantity?.value]);
    }
  }
});
