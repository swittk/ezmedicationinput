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

function preparedChoices(source: string, days: string[][] = [["04"], ["05"]]) {
  for (const dosage of views(parseSig(source))) {
    const [en, th] = labels(dosage);
    expect(en).toContain("on Monday");
    expect(en).toContain("Tuesday");
    expect(en).not.toContain("nasal");
    expect(th).not.toContain("ทางจมูก");
    expect(en.match(/1 sachet/g)).toHaveLength(2);
    expect(en.match(/30 mL/g)).toHaveLength(2);
    expect(th.match(/ดื่ม/g)).toHaveLength(2);
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    const choices = members.map(member => member.choice!);
    expect(choices[0].groupId).toBe(choices[1].groupId);
    expect(choices[0].branchId).not.toBe(choices[1].branchId);
    for (const read of [() => nextDueDoses(dosage, week), () => calculateTotalUnits({ dosage, ...week })])
      expect(read).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [i, choice] of choices.entries()) {
      const due = days[i].flatMap(day => ["08", "20"].map(hour => "2027-01-" + day + "T" + hour + ":00:00+00:00"));
      const options = { ...week, limit: due.length, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDoses(dosage, options)).toEqual(due);
      expect(calculateTotalUnits({ dosage, ...options })).toMatchObject({ totalUnits: due.length, unit: "sachet" });
    }
  }
}

it("retains the weekday choice inside a measured preparation before an explicit consumption head", () => {
  preparedChoices("Mix 1 sachet twice daily in 30 mL Monday or Tuesday and drink");
  preparedChoices("Mix 1 sachet twice daily in 30 mL Monday or Tuesday then drink");
});

it("retains either weekday with a Thai volume abbreviation before the selected drinking instruction", () => {
  preparedChoices("ผสมยา 1 ซอง วันละ 2 ครั้ง ในน้ำ 30 มล. วันจันทร์หรือวันอังคาร แล้วดื่ม");
  preparedChoices("ผสมยา 1 ซอง วันละ 2 ครั้ง ใน 30 มล. วันจันทร์หรือวันอังคาร แล้วดื่ม");
});

it("keeps a prohibited preparation and its two weekdays outside the dose alternatives", () => {
  for (const source of [
    "Do not mix 1 sachet twice daily in 30 mL Monday or Tuesday or drink.",
    "Do not mix 1 sachet twice daily in 30 mL Monday or Tuesday and drink."
  ]) for (const dosage of views(parseSig(source))) {
    const [en, th] = labels(dosage);
    expect(en).toContain("Do not mix 1 sachet twice daily in 30 mL Monday or Tuesday");
    expect(en.toLowerCase()).toContain("do not drink");
    expect(th).toContain("ห้ามผสม");
    expect(th).toContain("ห้ามดื่ม");
    expect(nextDueDoses(dosage, week)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage, ...week }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});

it("preserves a complete list on either side of the weekday disjunction in a preparation", () => {
  preparedChoices("Mix 1 sachet twice daily in 30 mL Monday and Tuesday or Friday and drink", [["04", "05"], ["08"]]);
  preparedChoices("Mix 1 sachet twice daily in 30 mL Monday or Tuesday and Thursday and drink", [["04"], ["05", "07"]]);
});

it("leaves the daily tablet independent of an unconsumed weekday preparation", () => {
  for (const source of [
    "Mix 1 sachet twice daily in 30 mL Monday or Tuesday and take 1 tablet daily",
    "Mix 1 sachet twice daily in 30 mL Monday or Tuesday. Take 1 tablet every morning."
  ]) for (const dosage of views(parseSig(source))) {
    const [en, th] = labels(dosage);
    expect(en).toContain("Mix 1 sachet in 30 mL twice daily Monday or Tuesday");
    expect(th).toContain("วันจันทร์หรือวันอังคาร");
    expect(en.toLowerCase()).toContain("take 1 tablet");
    expect(nextDueDoses(dosage, week)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage, ...week })).toMatchObject({ totalUnits: 7, unit: "tab" });
  }
  for (const dosage of views(parseSig("Mix 1 sachet twice daily in 30 mL Monday or Tuesday"))) {
    expect(nextDueDoses(dosage, week)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage, ...week }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});
