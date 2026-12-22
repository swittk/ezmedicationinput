import { expect, it } from "vitest";
import { AdviceArgumentRole, AdvicePolarity, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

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

it.each([
  ["en", "Do not mix 1 sachet twice daily in 30 mL on Monday.", "Take 1 tablet every morning.",
    AdviceArgumentRole.Material, "30 mL", "twice daily", "Monday"],
  ["th", "ห้ามผสม 1 ซอง วันละ 2 ครั้ง ในน้ำ 30 มล วันจันทร์.", "กิน 1 เม็ด ทุกเช้า.",
    AdviceArgumentRole.Substance, "น้ำ 30 มล", "วันละ 2 ครั้ง", "วันจันทร์"]
] as const)("never turns a signed calendar preparation medium into a nasal dose in %s",
  (locale, warning, medication, mediumRole, medium, cadence, weekday) => {
    for (const [source, hasMedication] of [[warning, false], [warning + " " + medication, true],
      [medication + " " + warning, true]] as const) {
      const result = parseSig(source, { locale });
      expect(result.meta.leftoverText).toBeFalsy();
      for (const wire of views(result)) {
        const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
        const doses = rows.flatMap(row => row.amounts ?? []);
        expect(doses.map(dose => [dose.quantity.value, dose.quantity.unit])).toEqual(hasMedication ? [[1, "tab"]] : []);
        const warnings = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
          .filter(action => action.predicate.lemma === "mix" && action.polarity === AdvicePolarity.Negate);
        expect(warnings).toHaveLength(1);
        const grounded = (role: AdviceArgumentRole) => warnings[0].args.filter(arg => arg.role === role)
          .map(arg => source.slice(arg.span!.start, arg.span!.end));
        expect(grounded(mediumRole)).toEqual([medium]);
        expect(grounded(AdviceArgumentRole.Time)).toEqual([cadence, weekday]);
        if (hasMedication) {
          expect(nextDueDoses(wire, { ...week, limit: 7 })).toEqual(Array.from({ length: 7 },
            (_, i) => "2027-01-" + String(i + 4).padStart(2, "0") + "T08:00:00+00:00"));
          expect(calculateTotalUnits({ dosage: wire, ...week })).toMatchObject({ totalUnits: 7, unit: "tab" });
        } else {
          expect(nextDueDoses(wire, week)).toEqual([]);
          expect(() => calculateTotalUnits({ dosage: wire, ...week })).toThrowError(
            expect.objectContaining({ code: "missing-dose" }));
        }
      }
    }
  });

it("keeps an explicitly authored IN dose executable on its actual weekday", () => {
  for (const wire of views(parseSig("Use 30 mL IN twice daily on Monday."))) {
    const [row] = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 30, unit: "mL" });
    expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "46713006" }));
    expect(nextDueDoses(wire, week)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: wire, ...week })).toMatchObject({ totalUnits: 60, unit: "mL" });
  }
});
