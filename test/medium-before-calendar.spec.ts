import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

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

it("keeps an English measured mixing liquid separate from the weekday sachet dose", () => {
  for (const input of views(parseSig("Mix 1 sachet twice daily in 30 mL Monday and Tuesday and drink"))) {
    const [en, th] = labels(input);
    expect(en).toContain("Mix 1 sachet in 30 mL and drink twice daily on Monday and Tuesday");
    expect(th).toContain("30 มิลลิลิตร");
    expect(th).not.toContain("ทางจมูก");
    expect(calculateTotalUnits({ dosage: input, ...week })).toMatchObject({ totalUnits: 4, unit: "sachet" });
    expect(nextDueDoses(input, { ...week, limit: 4 })).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00",
      "2027-01-05T08:00:00+00:00", "2027-01-05T20:00:00+00:00"
    ]);
  }
});

it("keeps the Thai unit period on the mixing liquid ahead of the weekday list", () => {
  for (const [source, totalUnits] of [
    ["ผสมยา 1 ซอง วันละ 2 ครั้ง ใน 30 มล. วันจันทร์ แล้วดื่ม", 2],
    ["ผสมยา 1 ซอง วันละ 2 ครั้ง ใน 30 มล. วันจันทร์และวันอังคาร แล้วดื่ม", 4]
  ] as const) for (const input of views(parseSig(source))) {
    const [en, th] = labels(input);
    expect(en).toContain("in 30 mL");
    expect(en).not.toContain("nasal");
    expect(th).toContain("ผสมยา 1 ซองใน30 มิลลิลิตร");
    expect(th).toContain("ดื่มวันละ 2 ครั้ง");
    expect(calculateTotalUnits({ dosage: input, ...week })).toMatchObject({ totalUnits, unit: "sachet" });
  }
});

it("keeps a weekday restriction with a prohibited preparation before the next action", () => {
  for (const source of [
    "Do not mix 1 sachet twice daily in 30 mL Monday and drink.",
    "Do not mix 1 sachet twice daily in 30 mL Monday or take 1 tablet at 8 am or 8 pm.",
    "ห้ามผสมยา 1 ซอง วันละ 2 ครั้ง ใน 30 มล. วันจันทร์และวันอังคาร แล้วดื่ม"
  ]) for (const input of views(parseSig(source))) {
    const [en, th] = labels(input);
    expect(en).toContain("Do not mix 1 sachet");
    expect(en).not.toContain("nasal");
    expect(th).toContain("ห้ามผสม");
    expect(th).toContain("วันจันทร์");
    if (source.includes("take 1 tablet")) {
      expect(en).toMatch(/do not take 1 tablet/i);
      expect(en).toMatch(/8 am or 8 pm|8:00 am or 8:00 pm/i);
    }
    expect(nextDueDoses(input, week)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...week })).toThrowError(
      expect.objectContaining({ code: "missing-dose" }));
  }
});

it("leaves a separately ordered daily tablet independent of a prohibited Monday preparation", () => {
  for (const source of [
    "Take 1 tablet every morning. Do not mix 1 sachet twice daily in 30 mL Monday.",
    "Do not mix 1 sachet twice daily in 30 mL Monday. Take 1 tablet every morning."
  ]) for (const input of views(parseSig(source))) {
    const [en] = labels(input);
    expect(en).toContain("Do not mix 1 sachet twice daily in 30 mL Monday");
    expect(calculateTotalUnits({ dosage: input, ...week })).toMatchObject({ totalUnits: 7, unit: "tab" });
    expect(nextDueDoses(input, week)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
  }
});

it("retains an independently licensed nasal dose on the same two weekdays", () => {
  for (const input of views(parseSig("Use 0.1 mL IN twice daily on Monday and Tuesday."))) {
    const [en, th] = labels(input);
    expect(en).toContain("0.1 mL via nasal route twice daily on Monday and Tuesday");
    expect(th).toContain("ทางจมูก");
    expect(calculateTotalUnits({ dosage: input, ...week })).toMatchObject({ totalUnits: 0.4, unit: "mL" });
  }
});
