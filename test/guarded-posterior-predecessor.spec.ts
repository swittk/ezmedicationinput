import { describe, expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const query = { orderedAt: "2026-10-21T00:00:00Z", from: "2026-10-21T00:00:00Z", timeZone: "UTC", limit: 5 };
const first = "take 1 tablet daily at 08:00", second = "30 minutes later inject 2 mL";

describe("a later interval needs the actual occurrence of a clinically guarded predecessor", () => {
  it.each([
    [first + " if SBP below 90, then " + second, ["measurement", undefined], [2], [1, 1, 1, 1, 1]],
    [first + " only if dizzy, then " + second, ["state", undefined], [2], [1, 1, 1, 1, 1]],
    [first + " unless SBP below 90, then " + second, ["not", undefined], [2], [1, 1, 1, 1, 1]],
    ["If SBP below 90, " + first + ", then " + second, ["measurement", "measurement"], [2], [1, 1, 1, 1, 1]],
    ["Unless dizzy, " + first + ", then " + second + " at 09:15", ["not", "not"], [2], [1, 1, 1, 1, 1]],
    [first + " then 30 minutes later take 2 tablets unless dizzy, then 1 hour later inject 3 mL",
      [undefined, "not", undefined], [3], [1, 2, 1, 2, 1]],
    [first + " then 30 minutes later take 2 tablets if SBP below 90, then 1 hour later inject 3 mL",
      [undefined, "measurement", undefined], [3], [1, 2, 1, 2, 1]],
    [first + " only if dizzy, then inject 2 mL daily at 15:00", ["state", undefined], [], [1, 2, 1, 2, 1]]
  ] as const)("%s", (source, predicates, pending, due) => {
    const r = parseSig(source + ".");
    expect(r.meta.leftoverText ?? "").toBe("");
    for (const wire of [r.meta.canonical.course!, toFhirR5Dosages(r.fhir, r.course), r.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
      const members = course.stages.flatMap(s => s.administrations);
      const value = (a: typeof members[number]) => a.amounts?.[0]?.quantity?.value;
      expect(members.map(value)).toEqual(predicates.length === 2 ? [1, 2] : [1, 2, 3]);
      expect(members.map(a => a.predicate?.kind)).toEqual(predicates);
      expect(members.filter(a => a.provisionalSchedule).map(value)).toEqual(pending);
      for (const a of members) if (a.provisionalSchedule) {
        expect(a.schedule).toBeUndefined();
        const own = value(a) === 2 ? "30 minutes later" : "1 hour later";
        expect(a.additionalInstructions?.map(x => x.text)).toEqual(source.includes("09:15") ? [own, "at 09:15"] : [own]);
      }
      const occurrences = nextDueDosesDetailed(course, query);
      expect(occurrences.map(x => value(x.administration))).toEqual(due);
      if (source.includes("15:00")) expect(occurrences[1].time.slice(11, 16)).toBe("15:00");
    }
  });
});
