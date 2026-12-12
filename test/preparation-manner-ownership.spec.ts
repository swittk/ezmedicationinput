import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

function views(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

it("keeps Thai mixing manner and BID independent of the once daily 5 mL", () => {
  const source = "ผสมให้เข้ากันวันละสองครั้งและรับประทาน 5 มิลลิลิตรวันละครั้ง";
  for (const input of views(parseSig(source))) {
    const stage = importCanonicalCourse(input).stages[0];
    expect(stage.administrations).toHaveLength(1);
    const member = stage.administrations[0];
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(member.syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "mix" }, args: [
        { role: "manner", text: "ให้เข้ากัน", conceptId: "until-combined", span: { start: 3, end: 13 } },
        { role: "time", normalized: "BID", span: { start: 13, end: 26 } }
      ] }
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 35, unit: "mL" });
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("ผสมให้เข้ากันวันละสองครั้ง");
  }
});

it("preserves the negated preparation without introducing affirmative Give", () => {
  for (const input of views(parseSig("ห้ามผสมให้เข้ากัน"))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "mix" }, polarity: "negate", args: [{ role: "manner", conceptId: "until-combined" }] }
    ]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Do not mix until combined.");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe("ห้ามผสมให้เข้ากัน.");
  }
});

it("keeps a real measured Give imperative after a separate mixing instruction", () => {
  for (const input of views(parseSig("ผสมแล้วให้ 5 มิลลิลิตรวันละครั้ง"))) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe("Mix; then give 5 mL once daily.");
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 35, unit: "mL" });
  }
});

it("preserves the five preparation days and the independent three daily tablets", () => {
  const source = "Mix well twice daily for 5 days then take 1 tablet once daily for 3 days";
  for (const [index, input] of views(parseSig(source)).entries()) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.schedule?.recurrence).toMatchObject({
      frequency: 1, period: 1, periodUnit: "d",
      courseLength: index === 0 ? { value: 3, unit: "d" }
        : { value: 3, unit: "days", system: "http://unitsofmeasure.org", code: "d" }
    });
    expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "manner" }, { role: "time", normalized: "BID" }, { role: "duration", quantity: { value: 5, unit: "d" } }
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 3, unit: "tab" });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Mix thoroughly twice daily for 5 days; then take 1 tablet orally once daily for 3 days.");
  }
});

it("does not use an earlier signed preparation cadence to supply an unscheduled tablet", () => {
  for (const source of ["Mix well twice daily then take 1 tablet", "Shake thoroughly twice daily then take 1 tablet",
    "ผสมให้เข้ากัน วันละ 2 ครั้ง แล้วรับประทานครั้งละ 1 เม็ด"]) {
    for (const input of views(parseSig(source))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence).toBeUndefined();
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.syntax?.instructionGraph?.actions[0].args).toContainEqual(
        expect.objectContaining({ role: "time", normalized: "BID" }));
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
});

it("separates the medication sachet and 30 mL water from a following Thai manner", () => {
  const source = "ผสมยา 1 ซองในน้ำ 30 มิลลิลิตรให้เข้ากันแล้วดื่มวันละ 1 ครั้ง";
  for (const input of views(parseSig(source))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "theme", quantity: { value: 1, unit: "sachet" } },
      { role: "substance", conceptId: "water", text: "น้ำ 30 มิลลิลิตร", quantity: { value: 30, unit: "mL" } },
      { role: "manner", conceptId: "until-combined", text: "ให้เข้ากัน" }
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 7, unit: "sachet" });
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("น้ำ 30 มิลลิลิตรให้เข้ากัน");
  }
});

it("keeps a registered complete vehicle intact when its last word could express a manner", () => {
  const parsed = parseSig("Mix with water well", {
    instructionConceptMap: { "water well": {
      role: AdviceArgumentRole.Substance, code: "clinic-vehicle", display: "clinic water well", i18n: { th: "น้ำคลินิก" }
    } }
  });
  for (const input of views(parsed)) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[0].args)
      .toMatchObject([{ role: "substance", conceptId: "clinic-vehicle", text: "water well" }]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe("Mix with clinic water well.");
  }
});
