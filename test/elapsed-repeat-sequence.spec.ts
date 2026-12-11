import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages,
  type ParseOptions } from "../src";

const query = { from: "2026-10-21T01:00:00Z", orderedAt: "2026-10-21T01:00:00Z",
  timeZone: "UTC", limit: 5, durationValue: 3, durationUnit: "d" as const };
const start = "2026-10-21T01:00:00+00:00";

function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course))),
    JSON.parse(JSON.stringify(p.fhirNext))];
}

describe("elapsed Repeat as a separate sequence point", () => {
  it.each([
    ["Take 1 tablet now then repeat after 6 hours", 360, "21T07:00", 1, 2],
    ["Take 1 tablet now then repeat in 6 hours", 360, "21T07:00", 1, 2],
    ["Take 1 tablet now then repeat after 90 minutes", 90, "21T02:30", 1, 2],
    ["Take 1 tablet now then repeat after half an hour", 30, "21T01:30", 1, 2],
    ["Take 1 tablet now then repeat after 1 day", 1440, "22T01:00", 1, 2],
    ["Take half a tablet now then repeat after 6 hours", 360, "21T07:00", 0.5, 1],
    ["1 tablet now then repeat after 6 hours", 360, "21T07:00", 1, 2],
    ["1 tab PO stat then repeat after 6 hours", 360, "21T07:00", 1, 2],
    ["Inject 2 mL now then repeat after 6 hours", 360, "21T07:00", 2, 4],
    ["Instill 1 drop in both eyes now then repeat after 2 hours", 120, "21T03:00", 1, 4],
    ["กิน 1 เม็ดทันที แล้วกินซ้ำหลัง 2 ชั่วโมง", 120, "21T03:00", 1, 2]
  ] as const)("selects the measured antecedent and one delayed point for %s", (source, minutes, clock, value, total) => {
    for (const input of views(source)) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      for (const stage of course.stages) {
        expect(stage.administrations).toHaveLength(1);
        expect(stage.administrations[0].amounts?.[0]?.quantity?.value).toBe(value);
      }
      const first = course.stages[0].administrations[0], second = course.stages[1].administrations[0];
      expect(first.delayMinutes).toBeUndefined();
      expect(second.delayMinutes).toBe(minutes);
      expect(second.schedule?.recurrence?.count).toBe(1);
      expect(nextDueDoses(input, query)).toEqual([start, "2026-10-" + clock + ":00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(total);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.split(minutes + " minutes later")).toHaveLength(2);
      expect(th.split(minutes + " นาที")).toHaveLength(2);
      expect(en).not.toMatch(/then repeat/i);
      expect(th).not.toContain("ทำซ้ำ");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["after", "in"])("represents the separately supplied second amount once for %s", relation => {
    for (const input of views("Take 1 tablet now then repeat 2 tablets " + relation + " 2 hours")) {
      const course = importCanonicalCourse(input);
      expect(course.stages.map(stage => stage.administrations[0].amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(nextDueDoses(input, query)).toEqual([start, "2026-10-21T03:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(3);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.split("2 tablets")).toHaveLength(2);
      expect(th.split("2 เม็ด")).toHaveLength(2);
      expect(en).not.toMatch(/then repeat/i);
      expect(th).not.toContain("ทำซ้ำ");
    }
  });

  it.each([
    ["Take 1 tablet now and 2 tablets now then repeat after 6 hours", [start, start]],
    ["Take 1 tablet now maximum 1 tablet per 24 hours then repeat after 6 hours", [start]],
    ["Take 1 tablet now then repeat after 2-4 hours", [start]],
    ["Take 1 tablet now then repeat after 6 hours if needed", [start]],
    ["Take 1 tablet now then repeat after 6 hours if Zorbix flares", [start]],
    ["Take 1 tablet now then repeat after 6 hours max 2 doses", [start]]
  ] as const)("leaves a dependent or ambiguous follow-up for review in %s", (source, due) => {
    for (const input of views(source)) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const member = course.stages[0].administrations[course.stages[0].administrations.length - 1];
      expect(member.unresolvedFollowUpDose).toBe(true);
      expect(member.delayMinutes).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual(due);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
        expect.objectContaining({ code: "timing-required" }));
    }
  });

  it.each(["repeat test after 6 hours", "do not repeat after 6 hours", "rinse mouth then repeat after 6 hours"])(
    "keeps a separate procedural delay off the initial administration for %s", suffix => {
      for (const input of views("Take 1 tablet now then " + suffix)) {
        expect(nextDueDoses(input, query)).toEqual([start]);
        expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(1);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("after 6 hours");
      }
    });

  it("uses the configured lexical class even under a novel alias", () => {
    const source = "Take 1 tablet now then retake after 2 hours";
    const action = { code: "renew", semanticClass: "repeat", display: "Retake", procedural: true,
      realizer: "relation-duration" as const };
    for (const input of views(source, { instructionActionMap: { retake: action } })) {
      expect(nextDueDoses(input, query)).toEqual([start, "2026-10-21T03:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(2);
    }
  });
});
