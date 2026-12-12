import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const week = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2,
  durationValue: 7, durationUnit: "d" as const,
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


function choices(source: string, times: readonly string[], amounts: readonly number[]) {
  for (const dosage of views(parseSig(source))) {
    const [en, th] = labels(dosage);
    expect(en.toLowerCase()).toContain("do not mix");
    expect(th).toContain("ห้ามผสม");
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(times.length);
    expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
    expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
    for (const read of [() => nextDueDoses(dosage, week), () => calculateTotalUnits({ dosage, ...week })])
      expect(read).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [index, item] of members.entries()) {
      const choice = item.choice!;
      const selected = { ...week, alternativeChoices: { [choice.groupId]: choice.branchId } };
      const when = "T" + times[index] + ":00+00:00";
      expect(nextDueDoses(dosage, selected)).toEqual(["2027-01-04" + when, "2027-01-05" + when]);
      expect(calculateTotalUnits({ dosage, ...selected }))
        .toMatchObject({ totalUnits: amounts[index] * 7, unit: "tab" });
    }
  }
}

it("keeps a bare meridiem with its clock after a separate prohibited preparation", () => {
  for (const source of [
    "Do not mix 1 sachet twice daily in water. Take 1 tablet at 8 am or 8 pm.",
    "Do not mix 1 sachet twice daily in water then take 1 tablet at 8 am or 8 pm.",
    "Do not mix 1 sachet twice daily in water; take 1 tablet at 8 am or 8 pm.",
    "Take 1 tablet at 8 am or 8 pm. Do not mix 1 sachet twice daily in water."
  ]) choices(source, ["08:00", "20:00"], [1, 1]);
});

it("keeps an unequal hour separate from the quantity and preserves reverse clock order", () => {
  choices("Do not mix 1 sachet twice daily in water. Take 2 tablets at 7 am or 9 pm.", ["07:00", "21:00"], [2, 2]);
  choices("Do not mix 1 sachet twice daily in water. Take 1 tablet at 8 pm or 8 am.", ["20:00", "08:00"], [1, 1]);
});

it("retains a separately measured second dose when the same numeral also names a clock", () => {
  choices("Do not mix 1 sachet twice daily in water. Take 1 tablet at 8 am or take 8 tablets at 8 pm.", ["08:00", "20:00"], [1, 8]);
  choices("Do not mix 1 sachet twice daily in water. Take 1 tablet at 8 am or 2 tablets at 8 pm.", ["08:00", "20:00"], [1, 2]);
});

it("retains both Thai administration clocks after the signed preparation", () => {
  choices("ห้ามผสมยา 1 ซอง วันละ 2 ครั้ง ในน้ำ แล้วรับประทาน 1 เม็ด เวลา 8 am หรือ 8 pm", ["08:00", "20:00"], [1, 1]);
});
