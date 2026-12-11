import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { FhirPeriodUnit } from "../src/types";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", eventClock: { HS: "22:00" },
  durationValue: 7, durationUnit: FhirPeriodUnit.Day, limit: 14 };

function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)];
}

it.each([
  { source: "Hold 5 mL. Monday. Take 5 mL. daily.", dose: 5, except: ["mon"] },
  { source: "Withhold 5 mL. on Monday. Take 5 mL daily.", dose: 5, except: ["mon"] },
  { source: "Hold 5 mL. Monday and Wednesday. Take 5 mL. daily.", dose: 5, except: ["mon", "wed"] },
  { source: "งดยา 5 มล. วันจันทร์. รับประทาน 5 มล. ทุกวัน", dose: 5, except: ["mon"] },
  { source: "งดยา 5 มล. ในวันจันทร์. รับประทาน 10 มล. ทุกวัน", dose: 10, except: [] },
  { source: "งดยา 5 มล. วันจันทร์และวันพุธ. รับประทาน 5 มล. ทุกวัน", dose: 5, except: ["mon", "wed"] }
])("matches the calendar to the selected measured administration in $source", ({ source, dose, except }) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of views(parsed)) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: dose, unit: "mL" });
    expect(members[0].excludedWeekdays ?? []).toEqual(except);
    expect(members[0].syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { semanticClass: "withhold-administration" } }
    ]);
    const days = except.length === 2 ? [5, 7, 8, 9, 10] : except.length ? [5, 6, 7, 8, 9, 10] : [4, 5, 6, 7, 8, 9, 10];
    // Ask for the first opportunity beyond this week as well.
    const throughNext = [...days, except.length ? 12 : 11];
    expect(nextDueDoses(input, { ...query, limit: throughNext.length })).toEqual(
      throughNext.map(day => new Date(Date.UTC(2027, 0, day, 9)).toISOString().replace(".000Z", "+00:00"))
    );
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: dose * days.length, unit: "mL" });
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each(["Hold 5 mL. Monday.", "งดยา 5 มล. วันจันทร์."])("keeps %s unavailable as a positive dose", source => {
  for (const input of views(parseSig(source))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.amounts ?? []).toEqual([]);
    expect(member.syntax?.instructionGraph?.actions[0].predicate.semanticClass).toBe("withhold-administration");
    expect(nextDueDoses(input, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage: input }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});

it("preserves a measured weekday alternative without excluding either day", () => {
  for (const input of views(parseSig("Hold 5 mL. Monday or Tuesday. Take 5 mL. daily."))) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].excludedWeekdays).toBeUndefined();
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Monday or Tuesday");
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 35, unit: "mL" });
  }
});

it("leaves a weekday before another positive head with that administration", () => {
  for (const input of views(parseSig("Take 5 mL. Monday take 10 mL."))) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
    expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("10 mL orally once weekly on Monday");
    expect(() => calculateTotalUnits({ ...query, dosage: input }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
