import { expect, it } from "vitest";
import { FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const week = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2,
  durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] }, byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

function views(result: ReturnType<typeof parseSig>) {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [fresh(result.meta.canonical.course!), fresh(result.fhir), fresh(result.fhirNext),
    fresh(toFhirR5Dosages(result.fhir, result.course))];
}

function labels(input: ReturnType<typeof views>[number]) {
  return (["en", "th"] as const).map(locale => formatSig(input, "long", { locale, realizationMode: "normalized" }));
}


function independent(source: string, quantity: number, times: readonly string[], en: string, th: string) {
  for (const dosage of views(parseSig(source))) {
    const [english, thai] = labels(dosage);
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(times.length);
    expect(new Set(members.map(item => item.choice?.groupId)).size).toBe(1);
    expect(new Set(members.map(item => item.choice?.branchId)).size).toBe(times.length);
    expect(english.split(en)).toHaveLength(times.length + 1);
    expect(thai.split(th)).toHaveLength(times.length + 1);
    expect(english.toLowerCase()).not.toContain("do not take");
    expect(thai).not.toContain("ห้ามรับประทาน");
    for (const read of [() => nextDueDoses(dosage, week), () => calculateTotalUnits({ dosage, ...week })])
      expect(read).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [index, item] of members.entries()) {
      expect(item.amounts).toMatchObject([{ quantity: { value: quantity, unit: "tab" } }]);
      const choice = item.choice!;
      const selected = { ...week, alternativeChoices: { [choice.groupId]: choice.branchId } };
      const when = "T" + times[index] + ":00+00:00";
      expect(nextDueDoses(dosage, selected)).toEqual(["2027-01-04" + when, "2027-01-05" + when]);
      expect(calculateTotalUnits({ dosage, ...selected })).toMatchObject({ totalUnits: quantity * 7, unit: "tab" });
    }
  }
}

it("keeps the signed preparation on each branch of the separate measured dose", () => {
  independent("Do not mix 1 sachet twice daily in water and take 1 tablet at 8 am or 8 pm.",
    1, ["08:00", "20:00"], "Do not mix 1 sachet twice daily in water.", "ห้ามผสม");
  independent("Do not mix 1 sachet twice daily in milk and take 1 tablet at 8 am or 8 pm.",
    1, ["08:00", "20:00"], "Do not mix 1 sachet twice daily in milk.", "ห้ามผสม");
});

it("keeps the selected clocks separate from the preparation cadence in Thai and English", () => {
  independent("ห้ามผสมยา 1 ซอง วันละ 2 ครั้ง ในน้ำ และ รับประทานยา 1 เม็ด เวลา 08:00 หรือ 20:00",
    1, ["08:00", "20:00"], "Do not mix", "ห้ามผสมยา 1 ซอง");
  independent("Do not mix 1 sachet twice daily in water and take 1 tablet at 08:00 or 20:00.",
    1, ["08:00", "20:00"], "Do not mix", "ห้ามผสม");
});

it("retains the measured liquid complement and a different dose on the actual administration", () => {
  independent("Do not mix 1 sachet twice daily in 30 mL water and take 1 tablet at 8 am or 8 pm.",
    1, ["08:00", "20:00"], "Do not mix 1 sachet twice daily in 30 mL water.", "ห้ามผสม");
  independent("Do not mix 1 sachet twice daily in water and take 2 tablets at 7 am or 9 pm.",
    2, ["07:00", "21:00"], "Do not mix", "ห้ามผสม");
});

it("prohibits administration after disjunction or its own explicit prohibition", () => {
  for (const source of [
    "Do not mix 1 sachet twice daily in water or take 1 tablet at 8 am or 8 pm",
    "Do not mix 1 sachet twice daily in water and do not take 1 tablet at 8 am or 8 pm."
  ]) for (const dosage of views(parseSig(source))) {
    const [en, th] = labels(dosage);
    expect(en.toLowerCase()).toContain("do not take");
    expect(th).toContain("ห้ามรับประทาน");
    expect(nextDueDoses(dosage, week)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage, ...week })).toThrowError(
      expect.objectContaining({ code: "missing-dose" }));
  }
});

it("keeps both actions prohibited when the second clock can also start a bare dose", () => {
  const result = parseSig("Do not mix 1 sachet or take 1 tablet at 8 am or 8 pm.");
  expect(result.meta.leftoverText).toBeFalsy();
  for (const dosage of views(result)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].syntax?.instructionGraph?.actions.map(a => [a.predicate.lemma, a.polarity]))
      .toEqual([["mix", "negate"], ["take", "negate"]]);
    const [en, th] = labels(dosage);
    expect(en.toLowerCase()).toContain("do not take");
    expect(th).toContain("ห้ามรับประทาน");
    expect(nextDueDoses(dosage, week)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage, ...week })).toThrowError(
      expect.objectContaining({ code: "missing-dose" }));
  }
});
