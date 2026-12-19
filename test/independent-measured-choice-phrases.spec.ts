import { expect, it } from "vitest";
import { FhirPeriodUnit } from "../src/types";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

it.each([
  "Take 1 tablet at 08:00 or noon for two days then 2 tablets at 22:00 for three days. " +
    "Take 3 tablets at 09:00 or afternoon for two days then 4 tablets at 20:00 for three days.",
  "กิน 1 เม็ด เวลา 08:00 หรือ เที่ยง 2 วัน จากนั้น 2 เม็ด เวลา 22:00 3 วัน. " +
    "กิน 3 เม็ด เวลา 09:00 หรือ บ่าย 2 วัน จากนั้น 4 เม็ด เวลา 20:00 3 วัน."
])("keeps sentence-local timing choices and their own later measured phases: %s", source => {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeUndefined();
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 12 };
  for (const sourceForm of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const form = JSON.parse(JSON.stringify(sourceForm));
    const course = importCanonicalCourse(form);
    expect(course.stages.map(s => s.administrations.map(a => a.amounts?.[0]?.quantity?.value))).toEqual([[1, 1, 3, 3], [2, 4]]);
    const groups = course.stages[0].administrations.map(a => a.choice?.groupId);
    expect(groups[0]).toBeTruthy();
    expect(groups[1]).toBe(groups[0]);
    expect(groups[2]).toBeTruthy();
    expect(groups[3]).toBe(groups[2]);
    expect(groups[2]).not.toBe(groups[0]);
    expect(course.stages[1].administrations.map(a => a.choice)).toEqual([undefined, undefined]);
    expect(course.stages[1].administrations.map(a => a.schedule?.recurrence?.clocks)).toEqual([["22:00:00"], ["20:00:00"]]);
    expect(() => nextDueDoses(form, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});

it("executes each required successor after its own sentence's course, not the other sentence's course", () => {
  const first = "Take 1 tablet at 08:00 or noon for two days then 2 tablets at 22:00 for three days.";
  const second = "Take 3 tablets at 09:00 or afternoon for five days then 4 tablets at 20:00 for three days.";
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
    eventClock: { NOON: "12:00", AFT: "15:00" }, limit: 20 };
  function due(source: string, chooseCalendar: boolean) {
    const result = parseSig(source);
    expect(result.meta.leftoverText).toBeUndefined();
    return [result.meta.canonical.course!, result.fhir, result.fhirNext].map(view => {
      const form = JSON.parse(JSON.stringify(view));
      const alternativeChoices: Record<string, string> = {};
      const course = importCanonicalCourse(form);
      for (const stage of course.stages) for (const member of stage.administrations) {
        if (!member.choice) continue;
        const isCalendar = !!member.schedule?.recurrence?.anchors?.length;
        if (isCalendar === chooseCalendar)
          alternativeChoices[member.choice.groupId] = member.choice.branchId;
      }
      return nextDueDoses(form, { ...query, alternativeChoices });
    });
  }
  for (const calendar of [false, true]) {
    const separateFirst = due(first, calendar), separateSecond = due(second, calendar);
    const together = due(first + " " + second, calendar);
    for (let i = 0; i < together.length; i++) {
      expect(together[i]).toEqual(separateFirst[i].concat(separateSecond[i]).sort());
      expect(together[i]).toContain("2027-01-06T22:00:00+00:00");
      expect(together[i]).toContain("2027-01-09T20:00:00+00:00");
      expect(together[i]).toHaveLength(13);
    }
  }
});

it.each([
  ["Take 1 mL at 06:00 or Take 2 mL at 07:00 or Take 3 mL at 08:00 for 3 days", 3],
  ["กิน 1 มล เวลา 06:00 หรือ กิน 2 มล เวลา 07:00 หรือ กิน 3 มล เวลา 08:00 เป็นเวลา 3 วัน", 3],
  ["Take 1 mL at 06:00 or 2 mL at 07:00 or 3 mL at 08:00 for 3 days", 3],
  [Array.from({ length: 6 }, (_, i) =>
    "Take " + (i + 1) + " wardcup at " + String(6 + i).padStart(2, "0") + ":00").join(" or ") + " for 3 days", 6]
] as const)("retains every measured option and executes only the chosen one: %s", (source, count) => {
  const parsed = parseSig(source, { unitMap: { wardcup: "mL" } });
  expect(parsed.meta.leftoverText).toBeUndefined();
  const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 7 };
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(form));
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members).toHaveLength(count);
    for (const [i, member] of members.entries()) expect(member.amounts?.[0]?.quantity).toMatchObject({ value: i + 1, unit: "mL" });
    expect(new Set(members.map(member => member.choice?.groupId)).size).toBe(1);
    expect(new Set(members.map(member => member.choice?.branchId)).size).toBe(count);
    expect(() => nextDueDoses(dosage, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [i, member] of members.entries()) {
      const choice = member.choice!, clock = String(i + 6).padStart(2, "0") + ":00:00";
      const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDoses(dosage, options)).toEqual(["04", "05", "06"].map(day =>
        "2027-01-" + day + "T" + clock + "+00:00"));
      expect(calculateTotalUnits({ ...options, dosage, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(3 * (i + 1));
    }
  }
});
