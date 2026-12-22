import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const opening = "Take 1 tablet 30 minutes before breakfast and at 20:00 for 7 days";
const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", eventClock: { CM: "08:00", CV: "18:00" }, limit: 3 };
const week2 = { ...query, from: "2027-01-08T00:00:00Z" };
const length = { durationValue: 7, durationUnit: FhirPeriodUnit.Day };
function forms(source: string, options?: ParseOptions) {
  const value = parseSig(source, options);
  return [value.meta.canonical.course!, value.fhir, value.fhirNext, toFhirR5Dosages(value.fhirNext)]
    .map(dosage => JSON.parse(JSON.stringify(dosage)) as typeof dosage);
}

describe("a measured displacement and a separately stated literal clock", () => {
  it.each([
    [opening, ["07:30", "20:00", "07:30"], 14],
    ["กิน 1 เม็ด 30 นาที ก่อนอาหารเช้า และเวลา 20:00 เป็นเวลา 7 วัน", ["07:30", "20:00", "07:30"], 14],
    [opening.replace("30 minutes before breakfast", "45 minutes after dinner"), ["18:45", "20:00", "18:45"], 14],
    [opening.replace("at 20:00", "at 20:00 and at 22:00"), ["07:30", "20:00", "22:00"], 21],
  ] as const)("keeps the amount at each actual position: %s", (source, times, total) => {
    for (const dosage of forms(source)) {
      const rows = nextDueDosesDetailed(dosage, query);
      expect(rows.map(row => row.time.slice(11, 16))).toEqual(times);
      for (const row of rows) expect(row.administration.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(calculateTotalUnits({ dosage, ...query, ...length }).totalUnits).toBe(total);
    }
  });

  it("keeps the new capsule on its own clock after the two timed tablet positions", () => {
    for (const dosage of forms(opening + ", then take 2 capsules at 14:00 for 7 days.")) {
      for (const [q, times, value, unit] of [
        [query, ["07:30", "20:00", "07:30"], 1, "tab"], [week2, ["14:00", "14:00", "14:00"], 2, "cap"]
      ] as const) {
        const rows = nextDueDosesDetailed(dosage, q);
        expect(rows.map(row => row.time.slice(11, 16))).toEqual(times);
        for (const row of rows) expect(row.administration.amounts?.[0]?.quantity).toMatchObject({ value, unit });
      }
    }
  });

  it.each(["19:00", "after-dinner"])("does not resolve the next dose against the absent %s position", target => {
    const text = opening + ", then take 2 tablets at the same times except the " + target + " dose for 7 days.";
    expect(parseSig(text).meta.leftoverText).toContain(target);
    for (const dosage of forms(text)) {
      expect(calculateTotalUnits({ dosage, ...query, ...length }).totalUnits).toBe(14);
      expect(nextDueDosesDetailed(dosage, week2)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, ...week2, ...length })).toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  });

  const clockFirst = "Take 1 tablet at 20:00 and 30 minutes before breakfast for 7 days";
  it.each([
    [clockFirst, "20:00", "07:30"],
    [clockFirst, "before-breakfast", "20:00"],
    ["กิน 1 เม็ด เวลา 20:00 และ 30 นาที ก่อนอาหารเช้า เป็นเวลา 7 วัน", "20:00", "07:30"],
  ])("resolves the reference when the clock comes first: %s except %s", (initial, target, time) => {
    const text = initial + ", then take 2 tablets at the same times except the " + target + " dose for 7 days.";
    for (const dosage of forms(text)) {
      expect(calculateTotalUnits({ dosage, ...query, ...length }).totalUnits).toBe(14);
      const due = nextDueDosesDetailed(dosage, week2);
      expect(due.map(row => row.time.slice(11, 16))).toEqual([time, time, time]);
      for (const row of due) expect(row.administration.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(calculateTotalUnits({ dosage, ...week2, ...length }).totalUnits).toBe(14);
    }
  });
  it("cannot subtract an unmentioned clock from the reversed positions", () => {
    const text = clockFirst + ", then take 2 tablets at the same times except the 19:00 dose for 7 days.";
    expect(parseSig(text).meta.leftoverText).toContain("19:00");
    for (const dosage of forms(text)) {
      expect(calculateTotalUnits({ dosage, ...query, ...length }).totalUnits).toBe(14);
      expect(nextDueDosesDetailed(dosage, week2)).toEqual([]);
    }
  });

  it.each([
    [opening, "Take 2 capsules at 14:00 for 7 days"],
    ["Take 2 capsules at 14:00 for 7 days", opening],
    [clockFirst, "Take 2 capsules at 14:00 for 7 days"],
    ["กิน 1 เม็ด 30 นาที ก่อนอาหารเช้า และเวลา 20:00 เป็นเวลา 7 วัน", "Take 2 capsules at 14:00 for 7 days"],
  ])("keeps independently written medicines distinct across a period: %s. %s", (left, right) => {
    for (const dosage of forms(left + ". " + right + ".")) {
      const rows = nextDueDosesDetailed(dosage, query);
      expect(rows.map(row => [row.time.slice(11, 16), row.administration.amounts?.[0]?.quantity?.value,
        row.administration.amounts?.[0]?.quantity?.unit]))
        .toEqual([["07:30", 1, "tab"], ["14:00", 2, "cap"], ["20:00", 1, "tab"]]);
      expect(() => calculateTotalUnits({ dosage, ...query, ...length }))
        .toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
    }
  });

  it("keeps both amounts with a semicolon separating two independent prescriptions", () => {
    for (const dosage of forms(opening + "; take 2 capsules at 14:00 for 7 days.")) {
      const rows = nextDueDosesDetailed(dosage, query);
      expect(rows.map(row => [row.time.slice(11, 16), row.administration.amounts?.[0]?.quantity?.unit]))
        .toEqual([["07:30", "tab"], ["14:00", "cap"], ["20:00", "tab"]]);
      expect(rows.map(row => row.administration.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 1]);
    }
  });

  it("does not export one independent tablet's displacement or clock onto the other tablet", () => {
    const other = "Take 3 tablets at 23:00 and 60 minutes before breakfast for 7 days";
    for (const dosage of forms(opening + ". " + other + ".")) {
      const rows = nextDueDosesDetailed(dosage, { ...query, limit: 4 });
      expect(rows.map(row => [row.time.slice(11, 16), row.administration.amounts?.[0]?.quantity?.value]))
        .toEqual([["07:00", 3], ["07:30", 1], ["20:00", 1], ["23:00", 3]]);
      expect(calculateTotalUnits({ dosage, ...query, ...length }).totalUnits).toBe(56);
    }
  });

  it("does not move the prior prescription's condition onto an independent timed tablet", () => {
    const first = "Only if SBP < 90, take 2 tablets at 14:00 for 7 days";
    for (const dosage of forms(first + ". " + opening + ".")) {
      const rows = nextDueDosesDetailed(dosage, { ...query, evaluateCondition: () => false });
      expect(rows.map(row => [row.time.slice(11, 16), row.administration.amounts?.[0]?.quantity?.value]))
        .toEqual([["07:30", 1], ["20:00", 1], ["07:30", 1]]);
    }
  });

  it("does not execute two positions when the source gives an explicit choice", () => {
    for (const dosage of forms(opening.replace("and at", "or at")))
      expect(() => nextDueDosesDetailed(dosage, query)).toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
  });

  it("does not turn a withholding instruction into an administration", () => {
    for (const dosage of forms(opening.replace("Take", "Withhold"))) expect(nextDueDosesDetailed(dosage, query)).toEqual([]);
  });

  it("does not borrow ordinary breakfast to schedule a measured dose at a provider-defined meal", () => {
    for (const dosage of forms(opening.replace("breakfast", "clinic breakfast"), { instructionConceptMap: {
      "clinic breakfast": { code: "clinic-breakfast", display: "clinic breakfast", role: AdviceArgumentRole.MealState }
    } })) {
      expect(nextDueDosesDetailed(dosage, query).some(row =>
        row.time.slice(11, 16) === "07:30" && row.administration.amounts?.length)).toBe(false);
    }
  });
});
