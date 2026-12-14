import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", eventClock: { HS: "21:35" },
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function views(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)];
}

function administrations(input: Parameters<typeof importCanonicalCourse>[0]) {
  const members = [];
  for (const stage of importCanonicalCourse(input).stages)
    for (const member of stage.administrations) members.push(member);
  return members;
}

it.each([
  ["Hold 2 tablets on Friday and take 2 tablets daily.", 12, undefined],
  ["Hold 2 tablets on Friday then take 2 tablets daily at bedtime.", 12, "21:35"],
  ["Hold 2 tablets on Friday and then take 2 tablets daily at 21:10.", 12, "21:10"],
  ["Hold 2 tablets on Friday and take 2 tablets daily with food.", 12, undefined],
  ["Hold 2 tablets on Friday and take 2 tablets daily for 5 days.", 8, undefined],
  ["Hold 1 tablet on Friday and take 2 tablets daily.", 14, undefined],
  ["ห้ามกิน 2 เม็ดวันศุกร์ และกิน 2 เม็ดก่อนนอนทุกวัน", 12, "21:35"],
  ["ห้ามกิน 2 เม็ดวันศุกร์ แล้วกิน 2 เม็ดทุกวันถ้าปวด", 12, undefined],
  ["ห้ามกิน 1 เม็ดวันศุกร์ และกิน 2 เม็ดทุกวัน", 14, undefined]
] as const)("binds the weekday of the first command before selecting a dose in %s", (source, units, clock) => {
  for (const input of views(source)) {
    const dosage = JSON.parse(JSON.stringify(input));
    const members = administrations(dosage);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    const dates = ["04", "05", "06", "07", "08", "09", "10"].filter(d => units === 14 || d !== "08");
    const due = nextDueDoses(dosage, { ...week, limit: 7 }).filter(t => t < "2027-01-11");
    expect(due.map(t => t.slice(8, 10))).toEqual(dates.slice(0, units / 2));
    if (clock) for (const t of due) expect(t.slice(11, 16)).toBe(clock);
    expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(units);
  }
});

it("selects the matching amount of a bedtime choice after a linked hold", () => {
  for (const input of views("Hold 2 tablets on Friday and take 2 tablets daily at bedtime or 3 tablets daily at bedtime.")) {
    const dosage = JSON.parse(JSON.stringify(input));
    const members = administrations(dosage);
    expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([2, 3]);
    expect(() => nextDueDoses(dosage, week)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [index, member] of members.entries()) {
      const choice = member.choice!;
      const options = { ...week, alternativeChoices: { [choice.groupId]: choice.branchId } };
      const days = ["04", "05", "06", "07", "08", "09", "10"].filter(d => index === 1 || d !== "08");
      expect(nextDueDoses(dosage, { ...options, limit: days.length }))
        .toEqual(days.map(d => `2027-01-${d}T21:35:00+00:00`));
      expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(index ? 21 : 12);
    }
  }
});

it.each([
  "ห้ามกิน 2 เม็ดวันศุกร์ หรือกิน 2 เม็ดทุกวัน",
  "ห้ามกิน 1 เม็ดวันศุกร์ หรือกิน 2 เม็ดทุกวัน",
  "อย่ากิน 2 เม็ดวันศุกร์ หรือกิน 2 เม็ดทุกวัน",
  "ห้ามรับประทาน 2 เม็ดวันศุกร์ หรือกิน 2 เม็ดทุกวัน"
])("never turns the prohibition into an affirmative Friday alternative in %s", source => {
  for (const input of views(source)) {
    const members = administrations(JSON.parse(JSON.stringify(input)));
    expect(members).toHaveLength(1);
    expect(members[0].choice).toBeUndefined();
    expect(members[0].syntax?.instructionGraph?.actions).toContainEqual(
      expect.objectContaining({ polarity: "negate", span: expect.objectContaining({ start: 0 }) }));
  }
});
