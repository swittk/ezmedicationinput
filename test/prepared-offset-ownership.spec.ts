import { describe, expect, it } from "vitest";
import { parseClauseSign } from "../src/parser";
import { selectedActionOrigin } from "../src/hpsg/action-binding";
import {
  calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse
} from "../src/index";

describe("prepared measured meal offsets", () => {
  const query = {
    orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    eventClock: { ACM: "08:00", ACV: "20:00" }
  };

  it.each([
    "Dissolve 1 tablet in water and drink 30 minutes before breakfast and before dinner immediately",
    "Dissolve 1 tablet in water and drink immediately 30 minutes before breakfast and before dinner",
    "ละลาย 1 เม็ดในน้ำ แล้วดื่ม 30 นาทีก่อนอาหารเช้าและก่อนอาหารเย็นทันที",
    "ละลาย 1 เม็ดในน้ำ แล้วดื่มทันที 30 นาทีก่อนอาหารเช้าและก่อนอาหารเย็น",
    "Take 1 tablet 30 minutes before breakfast and before dinner"
  ])("keeps one measured event list and local Immediate: %s", source => {
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    const native = parsed.meta.canonical.course!;
    if (!source.startsWith("Take")) {
      const selected = parseClauseSign(source)!.synsem;
      const immediate = selected.valence.temporal?.eventAnchors?.find(anchor => anchor.event === "IMD");
      expect(immediate?.selectedScope).toBe("procedure");
      expect(selectedActionOrigin(immediate!.owner!)).toBe(
        selectedActionOrigin(selected.head.dose!.actionBinding!.administration!));
    }
    const normalized = (input: Parameters<typeof formatSig>[0], locale: "en" | "th") =>
      formatSig(input, "long", { locale, realizationMode: "normalized" });
    for (const input of [native, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const rows = projectCanonicalCourse(course).fhir;
      expect(course.stages).toHaveLength(1);
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].timing?.repeat).toMatchObject({ when: ["ACM", "ACV"], offset: 30 });
      expect(rows[0].timing?.repeat?.boundsDuration).toBeUndefined();
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual([
        "2027-01-01T07:30:00+00:00", "2027-01-01T19:30:00+00:00",
        "2027-01-02T07:30:00+00:00", "2027-01-02T19:30:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "tab", quantityKind: "scheduled" });
      if (!source.startsWith("Take")) {
        const actions = course.stages[0].administrations[0].syntax?.instructionGraph?.actions ?? [];
        expect(actions.filter(frame => frame.predicate.lemma === "dissolve")).toHaveLength(1);
        const use = actions.filter(frame => frame.predicate.lemma === "drink");
        expect(use).toHaveLength(1);
        expect(use[0].args.filter(arg => arg.role === "time" && arg.conceptId === "immediacy"))
          .toHaveLength(1);
      }
      expect(normalized(input, "en")).toBe(normalized(native, "en"));
      expect(normalized(input, "th")).toBe(normalized(native, "th"));
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});
