import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const standing = "Take 5 mL at 08:00 and 10 mL at 20:00 daily for 2 days. ";
const thai = "กินยา 5 มล เวลา 08:00 และ 10 มล เวลา 20:00 ทุกวัน 2 วัน. ";
const anchor = "2026-12-07T00:00:00Z";
const schedule = { from: anchor, orderedAt: anchor, timeZone: "UTC", limit: 10 };
const allTimes = ["2026-12-07T08:00:00+00:00", "2026-12-07T20:00:00+00:00",
  "2026-12-08T08:00:00+00:00", "2026-12-08T20:00:00+00:00"];

function views(source: string, locale: NonNullable<ParseOptions["locale"]>) {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeUndefined();
  const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
  return [clone(parsed.meta.canonical.course!), clone(parsed.fhir), clone(parsed.fhirNext),
    clone(toFhirR5Dosages(parsed.fhir, parsed.course))];
}

it.each([
  ["en", standing + "If dizzy, do not take 5 mL, and do not take 10 mL.", [5, 10]],
  ["en", standing + "If dizzy, do not take 10 mL, and do not take 5 mL.", [10, 5]],
  ["en", standing + "If dizzy, do not take 5 mL at 08:00, and do not take 10 mL at 20:00.", [5, 10]],
  ["th", thai + "ถ้าเวียนศีรษะ ห้ามกิน 5 มล และห้ามกิน 10 มล.", [5, 10]]
] as const)("selects both authored withholding Targets for %s: %s", (locale, source, amounts) => {
  for (const dosage of views(source, locale)) {
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => [member.amounts?.[0].quantity?.value, member.schedule?.recurrence?.clocks?.[0]]))
      .toEqual([[5, "08:00:00"], [10, "20:00:00"]]);
    for (const member of members) {
      expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", expected: true } });
      const actions = member.syntax?.instructionGraph?.actions?.filter(action => action.polarity === "negate");
      expect(actions?.map(action => action.args.find(arg => arg.role === "amount")?.quantity?.value)).toEqual(amounts);
    }
    expect(nextDueDoses(dosage, { ...schedule, evaluateCondition: () => false })).toEqual([]);
    expect(nextDueDoses(dosage, { ...schedule, evaluateCondition: () => true })).toEqual(allTimes);
    expect(calculateTotalUnits({ ...schedule, dosage, durationValue: 7, durationUnit: FhirPeriodUnit.Day,
      evaluateCondition: () => true }).totalUnits).toBe(30);
  }
});

it("does not move the shared predicate onto a nonmatching clock or amount", () => {
  for (const [warning, remaining] of [
    ["If dizzy, do not take 5 mL at 20:00, and do not take 10 mL at 08:00.", allTimes],
    ["If dizzy, do not take 5 mL, and do not take 15 mL.", [allTimes[1], allTimes[3]]]
  ] as const) for (const dosage of views(standing + warning, "en")) {
    expect(nextDueDoses(dosage, { ...schedule, evaluateCondition: () => false })).toEqual(remaining);
    expect(nextDueDoses(dosage, { ...schedule, evaluateCondition: () => true })).toEqual(allTimes);
  }
});

it("preserves the two actual guard sources when each warning authors an If", () => {
  const source = standing + "If dizzy, do not take 5 mL. If pulse < 60, do not take 10 mL.";
  for (const dosage of views(source, "en")) {
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.predicate)).toMatchObject([
      { kind: "not", condition: { kind: "state", name: "dizzy" } },
      { kind: "not", condition: { kind: "measurement" } }
    ]);
    for (const [observed, due] of [
      [{ dizzy: false, pulse: 70 }, allTimes],
      [{ dizzy: true, pulse: 70 }, [allTimes[1], allTimes[3]]],
      [{ dizzy: false, pulse: 50 }, [allTimes[0], allTimes[2]]],
      [{ dizzy: true, pulse: 50 }, []]
    ] as const) expect(nextDueDoses(dosage, { ...schedule,
      evaluateCondition: condition => evaluateMedicationCondition(condition, observed) })).toEqual(due);
  }
});
