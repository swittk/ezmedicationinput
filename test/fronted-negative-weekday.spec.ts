import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src/index";
import { FhirPeriodUnit } from "../src/types";

const week = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
  timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day
};

it.each([
  ["Do not take 1 tablet on Monday, take 2 tablets daily.", 14],
  ["Do not take 2 tablets on Monday, take 2 tablets daily.", 12],
  ["Do not take on Monday, take 2 tablets daily.", 12],
  ["Do not take 1 tablet on Monday. Take 2 tablets daily.", 14],
  ["Never take 1 tablet on Monday; take 2 tablets daily.", 14],
  ["ห้ามกิน 1 เม็ดวันจันทร์. กิน 2 เม็ดทุกวัน", 14],
  ["Do not take 2 tablets on Monday. Take 2 tablets daily.", 12],
  ["Do not take on Monday. Take 2 tablets daily.", 12],
  ["ห้ามกิน 1 เม็ดวันจันทร์ แล้วกิน 2 เม็ดทุกวัน", 14],
  ["ห้ามรับประทาน 1 เม็ด วันจันทร์ แล้วกิน 2 เม็ดทุกวัน", 14],
  ["ห้ามกินวันจันทร์. กิน 2 เม็ดทุกวัน", 12]
] as const)("does not administer the initial prohibited dose in %s", (source, total) => {
  const parsed = parseSig(source);
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const course = importCanonicalCourse(dosage);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits: total, unit: "tab" });
    const due = nextDueDoses(dosage, { ...week, limit: 2 });
    expect(due[0].slice(0, 10)).toBe(total === 14 ? "2027-01-04" : "2027-01-05");
    if (total === 14) {
      const actions = members[0].syntax?.instructionGraph?.actions;
      expect(actions).toContainEqual(expect.objectContaining({
        polarity: "negate", predicate: expect.objectContaining({ lemma: "take" })
      }));
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain("ห้าม");
    }
  }
});

it("keeps two positive administrations when both are prescribed", () => {
  const parsed = parseSig("Take 1 tablet on Monday. Take 2 tablets daily.");
  for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits: 15, unit: "tab" });
  }
});
