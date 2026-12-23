import { expectFrontedHoldReading } from "./helpers/fronted-unspecified-hold";
import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

const cases = [
  ["en", ["Hold on Monday and Wednesday", "Skip on Tuesday and Thursday", "Do not take on Friday and Sunday"]],
  ["th", ["งดวันจันทร์และวันพุธ", "งดยาวันอังคารและวันพฤหัสบดี", "งดวันศุกร์และวันอาทิตย์"]]
] as const;
const from = "2027-01-04T00:00:00Z", query = { from, orderedAt: from, timeZone: "UTC", limit: 20 };

it.each(cases)("keeps three independently dated warnings without issuing reminders: %s", (_locale, warnings) => {
  const source = warnings.join(". ") + ".";
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
    toFhirR5Dosages(structuredClone(p.fhirNext))]) {
    const course = importCanonicalCourse(input);
    const authored: string[] = [];
    for (const stage of course.stages) for (const member of stage.administrations)
      for (const action of member.syntax?.instructionGraph?.actions ?? []) authored.push(action.sourceText);
    expect(authored).toEqual(warnings);
    for (const row of projectCanonicalCourse(course).fhir) {
      expect(row.doseAndRate).toBeUndefined();
      expect(row.timing?.repeat?.dayOfWeek).toBeUndefined();
    }
    expect(nextDueDoses(input, query)).toEqual([]);
  }
});

it("does not interpret an unrelated affirmative reminder or measured sibling as a warning", () => {
  const positive = parseSig("Hold on Monday and Wednesday. At 08:00 on Thursday and Saturday.");
  const medication = parseSig("Hold on Monday and Wednesday. Take 3 capsules at 06:00 daily for 7 days.");
  for (const input of [positive.meta.canonical.course!, structuredClone(positive.fhir), structuredClone(positive.fhirNext),
    toFhirR5Dosages(structuredClone(positive.fhirNext))])
    expect(nextDueDoses(input, query).filter(t => t < "2027-01-11").map(t => t.slice(0, 10))).toEqual(["2027-01-07", "2027-01-09"]);
  for (const input of [medication.meta.canonical.course!, structuredClone(medication.fhir), structuredClone(medication.fhirNext),
    toFhirR5Dosages(structuredClone(medication.fhirNext))])
    expectFrontedHoldReading(input);
});
