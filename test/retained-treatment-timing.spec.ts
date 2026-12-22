import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const query = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
  eventClock: { MORN: "08:00", NIGHT: "21:00" }, limit: 4
};

function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

describe("Retained treatment and independently timed aftercare", () => {
  it("schedules the night treatment and leaves the morning wash on its action with or without punctuation", () => {
    const source = "Shampoo hair at night and leave overnight, then wash in the morning";
    for (const text of [source, source + "."]) {
      const parsed = parseSig(text), r6 = structuredClone(parsed.fhirNext);
      for (const input of [...views(parsed), structuredClone(toFhirR5Dosages(r6))]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        const member = members.find(member => member.method?.text === "Shampoo")!;
        expect(member.method?.text).toBe("Shampoo");
        expect(member.target?.text).toBe("hair");
        expect(member.schedule?.recurrence?.anchors).toEqual(["NIGHT"]);
        const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
        expect(actions.map(a => a.predicate.lemma)).toEqual(["shampoo", "leave", "wash"]);
        expect(actions[1].args).toContainEqual(expect.objectContaining({ role: "duration", conceptId: "overnight" }));
        expect(actions[2].args).toContainEqual(expect.objectContaining({ role: "time", conceptId: "morning" }));
        const reminders = nextDueDosesDetailed(input, query);
        expect(reminders.map(reminder => reminder.time)).toEqual([
          "2027-01-04T21:00:00+00:00", "2027-01-05T21:00:00+00:00",
          "2027-01-06T21:00:00+00:00", "2027-01-07T21:00:00+00:00"
        ]);
        expect(members.some(member => member.amounts?.length)).toBe(false);
        expect(reminders.some(reminder => reminder.administration.amounts?.length)).toBe(false);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 0 });
      }
    }
  });

  it("retains a measured morning rinse as an independent administration", () => {
    const parsed = parseSig("Shampoo hair at night, leave overnight, then rinse 5 mL in the morning.");
    for (const input of views(parsed)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(m => m.method?.text)).toEqual(["Shampoo", "Rinse"]);
      expect(members.map(m => m.schedule?.recurrence?.anchors)).toEqual([["NIGHT"], ["MORN"]]);
      expect(members[1].amounts?.[0].quantity?.value).toBe(5);
      expect(nextDueDoses(input, query).map(t => t.slice(11, 16))).toEqual(["08:00", "21:00", "08:00", "21:00"]);
    }
  });

  it("retains the authored negative on the morning instruction", () => {
    const parsed = parseSig("Shampoo hair at night, leave overnight, then do not wash in the morning.");
    for (const input of views(parsed)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].schedule?.recurrence?.anchors).toEqual(["NIGHT"]);
      expect(members[0].syntax?.instructionGraph?.actions[2]).toMatchObject({
        predicate: { lemma: "wash" }, polarity: "negate"
      });
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ห้ามล้างตอนเช้า");
    }
  });

  it("keeps an explicit topical route on its treatment through final rinsing", () => {
    const parsed = parseSig("Shampoo the scalp topically. Lather; leave on 5 minutes; then rinse thoroughly.");
    for (const input of views(parsed)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.method?.text).toBe("Shampoo");
      expect(member.target?.text).toBe("scalp");
      expect(member.route?.coding).toContainEqual(expect.objectContaining({ code: "6064005" }));
      const actions = member.syntax!.instructionGraph!.actions;
      expect(actions.map(a => a.predicate.lemma)).toEqual(["shampoo", "lather", "leave", "rinse"]);
      expect(actions[2].args).toContainEqual(expect.objectContaining({
        role: "duration", quantity: expect.objectContaining({ value: 5, unit: "min" })
      }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/^Shampoo the scalp/);
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  });
});
