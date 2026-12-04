import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceRelation, calculateTotalUnits, formatSig,
  importCanonicalCourse, nextDueDoses, parseSig
} from "../src";

describe("negative repeat with a measured activity complement", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 3 };
  const standing = ["2027-01-01T00:00:00+00:00", "2027-01-01T02:00:00+00:00", "2027-01-01T04:00:00+00:00"];
  const cases = [
    { source: "ทา 1 กรัม ทุก 2 ชั่วโมง และห้ามทาซ้ำหลังออกกำลังกาย 30 นาที",
      activity: "exercise", relation: AdviceRelation.After, minutes: 30, en: "30 minutes after exercise", th: "หลังออกกำลังกาย" },
    { source: "Apply 1 g every 2 hours and do not reapply 30 minutes after swimming if itchy.",
      activity: "swimming", relation: AdviceRelation.After, minutes: 30, en: "30 minutes after swimming if itchy", th: "หลังว่ายน้ำ" },
    { source: "Apply 1 g every 2 hours. Do not reapply 15 minutes before exercise.",
      activity: "exercise", relation: AdviceRelation.Before, minutes: 15, en: "15 minutes before exercise", th: "ก่อนออกกำลังกาย" },
    { source: "Apply 1 g every 2 hours. Do not reapply for 30 minutes.",
      relation: AdviceRelation.For, minutes: 30, en: "for 30 minutes", th: "เป็นเวลา 30 นาที" },
    { source: "Apply 1 g every 2 hours. Do not reapply 15 minutes before open studio.",
      relation: AdviceRelation.Before, minutes: 15, en: "15 minutes before open studio", th: "open studio" }
  ];

  it.each(cases)("keeps the negative instruction local: $source", fixture => {
    const parsed = parseSig(fixture.source), original = JSON.stringify(parsed), native = parsed.meta.canonical.course!;
    for (const input of [native, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(member.schedule?.recurrence).toMatchObject({ period: 2, periodUnit: "h" });
      expect(member.schedule?.recurrence?.activityTiming).toBeUndefined();
      expect(member.asNeeded).toBeUndefined();
      const action = member.syntax?.instructionGraph?.actions.find(frame => frame.predicate.lemma === "reapply");
      expect(action).toMatchObject({ polarity: "negate", relation: fixture.relation });
      if (fixture.activity) {
        const activity = action?.args.find(argument => argument.role === AdviceArgumentRole.Activity);
        const duration = action?.args.find(argument => argument.role === AdviceArgumentRole.Duration);
        expect(activity).toMatchObject({ conceptId: fixture.activity, relation: fixture.relation });
        expect(duration).toMatchObject({ relation: fixture.relation, quantity: { value: fixture.minutes, unit: "min" } });
        for (const argument of [activity, duration]) {
          expect(argument?.span).toBeDefined();
          expect(fixture.source.slice(argument!.span!.start, argument!.span!.end)).toBe(argument!.text);
        }
        expect(action?.args.some(argument => argument.role === AdviceArgumentRole.Object)).toBe(false);
      } else if (fixture.relation === AdviceRelation.For) {
        expect(action?.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Duration, relation: AdviceRelation.For, quantity: { value: 30, unit: "min" }
        }));
        expect(action?.args.some(argument => argument.role === AdviceArgumentRole.Activity)).toBe(false);
      } else {
        expect(action?.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Activity, text: "open studio", relation: AdviceRelation.Before
        }));
        expect(action?.args.find(argument => argument.role === AdviceArgumentRole.Activity)?.conceptId).toBeUndefined();
        expect(action?.args.some(argument => argument.role === AdviceArgumentRole.Duration)).toBe(false);
      }
      expect(nextDueDoses(input, query)).toEqual(standing);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 12, unit: "g", quantityKind: "scheduled" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain(`Do not reapply ${fixture.en}`);
      expect(th).toContain(fixture.th);
      if (fixture.activity) {
        expect(th).toContain(`${fixture.minutes} นาที`);
        expect(th).not.toContain("minutes");
        expect(en).not.toContain("reapply for");
        expect(en.match(/\b(?:before|after)\b/gu)).toHaveLength(1);
        expect(th.match(/(?:ก่อน|หลัง)/gu)).toHaveLength(1);
      }
      expect(en).toBe(formatSig(native, "long", { locale: "en", realizationMode: "normalized" }));
      expect(th).toBe(formatSig(native, "long", { locale: "th", realizationMode: "normalized" }));
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});
