import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const en = "Take 1 tablet at 08:00 and 20:00 daily for 2 days; if dizzy, ";
const th = "รับประทาน 1 เม็ด เวลา 08:00 และ 20:00 ทุกวัน 2 วัน. ถ้าเวียนศีรษะ ";
const at = "2027-01-04T00:00:00Z";
const schedule = { orderedAt: at, from: at, timeZone: "UTC", limit: 10 };
const all = ["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00",
  "2027-01-05T08:00:00+00:00", "2027-01-05T20:00:00+00:00"];
const morning = [all[0], all[2]], evening = [all[1], all[3]];
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const warning = "Unresolved medication-condition target: confirm which administration the instruction refers to.";

it.each([
  ["en", en + "hold the morning dose and hold the evening dose.", [true, true], [], ""],
  ["en", en + "hold the evening dose and hold the morning dose.", [true, true], [], ""],
  ["en", en + "hold the morning dose and hold the noon dose.", [true, false], evening, "noon"],
  ["en", en + "omit the noon dose and hold the evening dose.", [false, true], morning, "noon"],
  ["th", th + "งดยามื้อเช้า และ งดยามื้อเย็น.", [true, true], [], ""],
  ["th", th + "งดยามื้อเช้า และ งดยามื้อเที่ยง.", [true, false], evening, "เที่ยง"],
  ["th", th + "งดยามื้อเย็น และ งดยามื้อเช้า.", [true, true], [], ""]
] as const)("binds each authored withholding Action to its selected %s position: %s", (locale, source, predicates, due, unmatched) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeUndefined();
  expect(parsed.warnings.includes(warning)).toBe(Boolean(unmatched));
  for (const dosage of [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir),
    fresh(parsed.fhirNext), fresh(toFhirR5Dosages(parsed.fhir, parsed.course))]) {
    const before = JSON.stringify(dosage);
    const course = importCanonicalCourse(dosage);
    expect(course.instruction).toBe(source);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
    expect(members.map(member => member.predicate?.kind === "not")).toEqual(predicates);
    if (unmatched) expect(formatSig(dosage, "long", { locale })).toContain(unmatched);
    for (const [dizzy, expected] of [[false, all], [true, due]] as const) {
      const options = { ...schedule, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(condition, { dizzy, เวียนศีรษะ: dizzy }) };
      expect(nextDueDoses(dosage, options)).toEqual(expected);
      // The service already refuses a definitive inventory amount when a
      // retained unmatched target is active; intersected due clocks are known.
      if (!unmatched || !dizzy)
        expect(calculateTotalUnits({ dosage, ...options, durationValue: 2, durationUnit: "d" }).totalUnits)
          .toBe(expected.length);
    }
    expect(JSON.stringify(dosage)).toBe(before);
  }
});

it("does not extend the first If over an independently guarded sibling", () => {
  const parsed = parseSig(en + "hold the morning dose and if fever hold the evening dose.", { locale: "en" });
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const dosage of [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir),
    fresh(parsed.fhirNext), fresh(toFhirR5Dosages(parsed.fhir, parsed.course))]) {
    const before = JSON.stringify(dosage);
    for (const [dizzy, fever, due] of [
      [false, false, all], [true, false, evening], [false, true, morning], [true, true, []]
    ] as const) expect(nextDueDoses(dosage, { ...schedule, evaluateCondition: condition =>
      evaluateMedicationCondition(condition, { dizzy, fever }) })).toEqual(due);
    expect(JSON.stringify(dosage)).toBe(before);
  }
});
