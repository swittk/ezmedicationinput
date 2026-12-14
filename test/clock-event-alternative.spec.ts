import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, EventTiming, importCanonicalCourse,
  nextDueDosesDetailed, parseSig } from "../src/index";
import { parseClauseSign } from "../src/parser";
import { FhirPeriodUnit } from "../src/types";

describe("an alternative between a clock and a bare event", () => {
  const query = {
    orderedAt: "2026-11-01T00:00:00Z", from: "2026-11-01T00:00:00Z", timeZone: "UTC",
    eventClock: { [EventTiming.Noon]: "12:15", [EventTiming.Evening]: "18:35" },
    durationValue: 4, durationUnit: FhirPeriodUnit.Day, limit: 4
  };
  it.each([
    ["Take 1 tablet at 07:00 or noon for 2 days; then 2 tablets at 22:00", "12:15"],
    ["Take 1 tablet at 07:00 or evening for 2 days; then 2 tablets at 22:00", "18:35"],
    ["รับประทาน 1 เม็ด เวลา 07:00 หรือเที่ยง 2 วัน แล้ว 2 เม็ด เวลา 22:00", "12:15"],
    ["รับประทาน 1 เม็ด เวลา 07:00 หรือตอนเย็น 2 วัน แล้ว 2 เม็ด เวลา 22:00", "18:35"]
  ])("keeps both choices and the independent successor in %s", (source, eventTime) => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), stages = importCanonicalCourse(input).stages;
      expect(stages.map(stage => stage.administrations.length)).toEqual([2, 1]);
      const [clock, event] = stages[0].administrations;
      expect(clock.choice?.groupId).toBe(event.choice?.groupId);
      expect(clock.choice?.branchId).not.toBe(event.choice?.branchId);
      expect(stages[1].administrations[0].choice).toBeUndefined();
      expect(() => calculateTotalUnits({ ...query, dosage: input }))
        .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      for (const [index, member] of stages[0].administrations.entries()) {
        const choice = member.choice!, at = index ? eventTime : "07:00";
        const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDosesDetailed(input, options).map(dose =>
          [dose.time.slice(8, 16), dose.administration.amounts![0].quantity?.value])).toEqual([
          ["01T" + at, 1], ["02T" + at, 1], ["03T22:00", 2], ["04T22:00", 2]
        ]);
        expect(calculateTotalUnits({ ...options, dosage: input })).toMatchObject({ totalUnits: 6, unit: "tab" });
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("selects the actual Time argument of each Action", () => {
    const sign = parseClauseSign("Take 1 tablet at 07:00 or noon");
    expect(sign!.synsem.cont.utterance!.members.map(member =>
      member.synsem.valence.instructionActions?.[0].args.filter(arg =>
        arg.role === AdviceArgumentRole.Time).map(arg => arg.text))).toEqual([["07:00"], ["noon"]]);
  });
});
