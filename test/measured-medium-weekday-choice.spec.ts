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
  ]) {
    const original = parseSig(source);
    for (const text of [source, ...labels(original.meta.canonical.course!)]) {
      const parsed = parseSig(text);
      expect(parsed.meta.leftoverText).toBeFalsy();
      for (const dosage of views(parsed)) {
        const [en, th] = labels(dosage);
        expect(en).toContain("Mix 1 sachet in 30 mL twice daily Monday or Tuesday");
        expect(th).toContain("วันจันทร์หรือวันอังคาร");
        expect(en.toLowerCase()).toContain("take 1 tablet");
        expect(nextDueDoses(dosage, week)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage, ...week })).toMatchObject({ totalUnits: 7, unit: "tab" });
      }
    }
  }
  for (const dosage of views(parseSig("Mix 1 sachet twice daily in 30 mL Monday or Tuesday"))) {
    expect(nextDueDoses(dosage, week)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage, ...week }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});

it("keeps actual branch visits and product quantities after reading its own choice labels", () => {
  const cases: [string, [number, string, string[]][]][] = [
    ["Mix 1 sachet twice daily in 30 mL Monday and Tuesday or Friday and drink", [
      [1, "sachet", ["04T08", "04T20", "05T08", "05T20"]], [1, "sachet", ["08T08", "08T20"]]]],
    ["Choose one: Mix 2 sachets in 75 mL and drink twice daily on Monday and Tuesday or " +
      "Mix 3 sachets in 80 mL and drink once daily on Friday.", [
      [2, "sachet", ["04T08", "04T20", "05T08", "05T20"]], [3, "sachet", ["08T08"]]]],
    ["Take 1 tablet in the morning or Take 2 tablets at bedtime.", [
      [1, "tab", ["04T08","05T08","06T08","07T08","08T08","09T08","10T08"]],
      [2, "tab", ["04T22","05T22","06T22","07T22","08T22","09T22","10T22"]]]]
  ];
  for (const [text, expected] of cases) {
    const original = parseSig(text);
    for (const label of new Set([text, ...labels(original.meta.canonical.course!)])) {
      const reparsed = parseSig(label);
      expect(reparsed.meta.leftoverText).toBeFalsy();
      for (const dosage of views(reparsed)) {
        const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(expected.length);
        expect(new Set(members.map(m => m.choice?.groupId)).size).toBe(1);
        expect(new Set(members.map(m => m.choice?.branchId)).size).toBe(expected.length);
        for (const [i, [value, unit, positions]] of expected.entries()) {
          const choice = members[i].choice!;
          expect(members[i].amounts?.[0]?.quantity).toMatchObject({ value, unit });
          const options = { ...week, limit: positions.length + 1, eventClock: { MORN: "08:00", HS: "22:00" },
            alternativeChoices: { [choice.groupId]: choice.branchId } };
          expect(nextDueDoses(dosage, options).filter(point => point < "2027-01-11")).toEqual(
            positions.map(local => "2027-01-" + local + ":00:00+00:00"));
          expect(calculateTotalUnits({ ...options, dosage })).toMatchObject({ totalUnits: value * positions.length, unit });
        }
      }
    }
  }
});

it("does not let a localized heading manufacture an alternative", () => {
  for (const text of ["Choose one: Take 1 tablet daily.",
    "Choose one: Take 1 tablet daily and Take 2 tablets daily."]) {
    const input = parseSig(text);
    expect(input.meta.leftoverText).toBe("Choose one:");
    for (const dosage of views(input)) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows.every(m => !m.choice)).toBe(true);
      expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(text.indexOf(" and ") >= 0 ? 21 : 7);
    }
  }
});
