import { describe, expect, it } from "vitest";
import { parseSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed,
  calculateTotalUnits, toFhirR5Dosages } from "../src/index";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const q589Views = (parsed: ReturnType<typeof parseSig>) => [
  parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)
];

describe("FULL625273 projected replacement branch ownership", () => {
  it("I04 retains the after branch through a second exact dinner replacement", () => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, then increase only the after-dinner dose to 2 tablets for 7 days, then increase only the after-dinner dose to 3 tablets for 7 days";
    const parsed = parseSig(source), parsedBefore = structuredClone(parsed);
    for (const input of q589Views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(3);
      const first = course.stages[0].administrations, final = course.stages[2].administrations;
      expect(first).toHaveLength(2); expect(final).toHaveLength(3);
      expect(first.map(member => member.schedule?.recurrence?.anchors))
        .toStrictEqual([["ACM", "ACV"], ["PCM", "PCV"]]);
      expect(final.map(member => member.schedule?.recurrence?.anchors))
        .toStrictEqual([["ACM", "ACV"], ["PCM"], ["PCV"]]);
      expect(final.map(member => member.amounts?.[0].quantity?.value)).toStrictEqual([1, 1, 3]);
      expect(first.every(member => member.choice !== undefined)).toBe(true);
      expect(first[0].choice!.groupId).toBe(first[1].choice!.groupId);
      expect(first[0].choice!.branchId).not.toBe(first[1].choice!.branchId);
      expect(final.map(member => member.choice))
        .toStrictEqual([first[0].choice, first[1].choice, first[1].choice]);
      expect(final.map(member => member.schedule?.recurrence?.offset)).toStrictEqual([30, 60, 60]);
      for (const branch of [0, 1]) {
        const choice = first[branch].choice!;
        const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", limit: 2, eventClock: { CM: "08:00", CV: "18:00" },
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        for (const [day, dinnerAmount] of [["08", 2], ["15", 3]] as const) {
          const times = (branch ? ["09:00", "19:00"] : ["07:30", "17:30"])
            .map(clock => "2027-01-" + day + "T" + clock + ":00+00:00");
          const selected = { ...options, from: "2027-01-" + day + "T00:00:00Z" };
          expect(nextDueDoses(input, selected)).toStrictEqual(times);
          expect(nextDueDosesDetailed(input, selected).map(dose => ({
            time: dose.time, amount: dose.administration.amounts?.[0].quantity?.value,
            choice: dose.administration.choice
          }))).toStrictEqual(times.map((time, position) => ({
            time, amount: branch && position === 1 ? dinnerAmount : 1, choice
          })));
        }
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 21, durationUnit: "d" }))
          .toMatchObject({ totalUnits: branch ? 63 : 42, unit: "tab" });
      }
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(parsedBefore);
  });
});
