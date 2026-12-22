import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 2, durationUnit: FhirPeriodUnit.Day };

it.each([
  ["May repeat every 6 hours or take 1 capsule daily.", "Q6H", undefined],
  ["May repeat every 8 hours or take 1 capsule at 21:00", "Q8H", "21:00"],
  ["May repeat if needed every 6 hours or take 1 capsule daily", "Q6H", undefined],
  ["อาจกินซ้ำ PRN ทุก 6 ชั่วโมง หรือ กิน 1 แคปซูลวันละครั้ง", "Q6H", undefined]
] as const)("keeps the procedure without a dose or an inherited clock in %s", (source, cadence, clock) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)]) {
    const stages = importCanonicalCourse(input).stages;
    expect(stages.map(stage => stage.administrations.length)).toEqual([2]);
    const [repeat, capsule] = stages[0].administrations;
    expect(repeat.amounts ?? []).toEqual([]);
    expect(repeat.schedule?.recurrence).toBeUndefined();
    expect(repeat.syntax?.instructionGraph?.actions[0]?.args).toContainEqual(expect.objectContaining({
      role: "time", coding: expect.objectContaining({ code: cadence })
    }));
    expect(capsule.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "cap" });
    expect(capsule.choice?.groupId).toBe(repeat.choice?.groupId);
    expect(capsule.choice?.branchId).not.toBe(repeat.choice?.branchId);
    expect(() => nextDueDosesDetailed(input, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    const option = (m: typeof repeat) => ({
      ...query, alternativeChoices: { [m.choice!.groupId]: m.choice!.branchId }
    });
    expect(nextDueDosesDetailed(input, option(repeat))).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...option(repeat) })).toThrowError(
      expect.objectContaining({ code: "timing-required" })
    );
    const due = nextDueDosesDetailed(input, option(capsule));
    expect(due.length).toBeGreaterThan(0);
    expect(due.every(row => row.administration.amounts?.[0]?.quantity.unit === "cap")).toBe(true);
    if (clock) expect(due.every(row => row.time.slice(11, 16) === clock)).toBe(true);
    expect(calculateTotalUnits({ dosage: input, ...option(capsule) })).toMatchObject({ totalUnits: 2, unit: "cap" });
  }
});
