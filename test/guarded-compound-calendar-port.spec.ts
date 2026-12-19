import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 24,
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };
const standing = "Take 5 mL at 8 am and 9 pm. ";

it.each([
  [standing + "Hold 5 mL at 9 pm on Friday if dizzy.", "21:00", 70],
  [standing + "Hold 5 mL on Friday at 9 pm if fever.", "21:00", 70],
  [standing + "Withhold 5 mL at 8 am on Friday if dizzy.", "08:00", 70],
  [standing + "Skip 5 mL at 8 am on Friday if dizzy.", "08:00", 70],
  [standing + "Hold 5 mL at 8 am on Friday if dizzy then take 2 mL at 10 pm.", "08:00", 84],
  ["กิน 5 มล เวลา 08:00 และ 21:00 น. งดยา 5 มล วันศุกร์ เวลา 21:00 ถ้าเวียนศีรษะ", "21:00", 70],
  ["กิน 5 มล เวลา 08:00 และ 21:00 น. งด 5 มล เวลา 21:00 น. วันศุกร์ ถ้าเวียนศีรษะ", "21:00", 70]
] as const)("applies %s to its matching authored dose only", (source, clock, total) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText?.trim() ?? "").toBe("");
  const held = "2027-01-01T" + clock + ":00+00:00";
  for (const dosage of [p.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course))),
    JSON.parse(JSON.stringify(p.fhirNext))]) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    const target = rows.find(row => row.conditionTarget);
    expect(rows.filter(row => row.conditionTarget)).toHaveLength(1);
    expect(target?.schedule?.recurrence?.clocks).toEqual([clock + ":00"]);
    expect(target?.conditionTarget).toMatchObject({ excludedWeekdays: ["fri"],
      timeOfDay: [clock + ":00"], dose: { value: 5, unit: "mL" }, condition: { kind: "not" } });
    const seen: string[] = [];
    const yes = calculateTotalUnits({ ...query, dosage, evaluateCondition: (_, at) => { seen.push(at); return true; } });
    expect(seen).toEqual([held]);
    expect(yes.totalUnits).toBe(total);
    expect(calculateTotalUnits({ ...query, dosage, evaluateCondition: () => false }).totalUnits).toBe(total - 5);
    expect(() => calculateTotalUnits({ ...query, dosage }))
      .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    const all = nextDueDoses(dosage, { ...query, evaluateCondition: () => true }).filter(at => at < "2027-01-08");
    const due = nextDueDoses(dosage, { ...query, evaluateCondition: () => false }).filter(at => at < "2027-01-08");
    expect(all).toContain(held);
    expect(due).toEqual(all.filter(at => at !== held));
    if (total === 84) {
      expect(rows.find(row => row.amounts?.[0].quantity?.value === 2)?.conditionTarget).toBeUndefined();
      expect(due).toContain("2027-01-01T22:00:00+00:00");
    }
  }
});

it("retains an incompatible measured share for explicit review", () => {
  const p = parseSig(standing + "Hold 2 mL at 9 pm on Friday if dizzy.");
  expect(p.meta.leftoverText?.trim() ?? "").toBe("");
  for (const dosage of [p.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course))),
    JSON.parse(JSON.stringify(p.fhirNext))]) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity?.value).toBe(5);
    expect(rows[0].conditionTarget?.dose?.value).toBe(2);
    expect(() => calculateTotalUnits({ ...query, dosage, evaluateCondition: () => false }))
      .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
  }
});

it.each([
  ["Hold 5 mL on Friday before 9 pm if dizzy.", "before", "21:00:00", "08:00:00"],
  ["Hold 5 mL before 9 pm on Friday if dizzy.", "before", "21:00:00", "08:00:00"],
  ["Withhold 5 mL after 8 am on Friday if dizzy.", "after", "08:00:00", "21:00:00"],
  ["Avoid 5 mL on Friday before 9 pm if dizzy.", "before", "21:00:00", "08:00:00"],
  ["Do not take 5 mL on Friday before 9 pm if dizzy.", "before", "21:00:00", "08:00:00"],
  ["กิน 5 มล เวลา 08:00 และ 21:00 น. ห้ามกิน 5 มล วันศุกร์ หลังเวลา 08:00 ถ้าเวียนศีรษะ", "after", "08:00:00", "21:00:00"],
  ["กิน 5 มล เวลา 08:00 และ 21:00 น. ห้ามกิน 5 มล วันศุกร์ ก่อนเวลา 21:00 ถ้าเวียนศีรษะ", "before", "21:00:00", "08:00:00"],
  ["กิน 5 มล เวลา 08:00 และ 21:00 น. ห้ามกิน 5 มล ก่อนเวลา 21:00 วันศุกร์ ถ้าเวียนศีรษะ", "before", "21:00:00", "08:00:00"]
] as const)("preserves the owned directional clock in %s", (source, relation, boundary, held) => {
  const p = parseSig(source.startsWith("กิน") ? source : standing + source);
  expect(p.meta.leftoverText?.trim() ?? "").toBe("");
  for (const dosage of [p.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course))),
    JSON.parse(JSON.stringify(p.fhirNext))]) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    const target = rows.find(row => row.conditionTarget)?.conditionTarget;
    expect(target).toMatchObject({ excludedWeekdays: ["fri"], clockLimit: { relation, time: boundary },
      dose: { value: 5, unit: "mL" }, condition: { kind: "not" } });
    expect(target?.timeOfDay).toBeUndefined();
    const seen: string[] = [];
    expect(calculateTotalUnits({ ...query, dosage, evaluateCondition: (_, at) => {
      seen.push(at); return true;
    } }).totalUnits).toBe(70);
    expect(seen).toEqual(["2027-01-01T" + held + "+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage, evaluateCondition: () => false }).totalUnits).toBe(65);
    expect(nextDueDoses(dosage, { ...query, evaluateCondition: () => false })).toContain("2027-01-01T" + boundary + "+00:00");
    expect(() => calculateTotalUnits({ ...query, dosage }))
      .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
  }
});
