import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = {
  orderedAt: "2026-10-21T01:00:00Z", from: "2026-10-21T01:00:00Z", timeZone: "UTC",
  durationValue: 1, durationUnit: FhirPeriodUnit.Day, limit: 2, config: { eventClock: { CM: "08:00", CV: "18:00" } }
};

function views(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)];
}

describe("local measures on coordinated meal heads", () => {
  it.each([
    "Take 1 tablet 30 minutes before breakfast and before dinner 60 minutes",
    "กิน 1 เม็ด ก่อนอาหารเช้า 30 นาที และก่อนอาหารเย็น 60 นาที"
  ])("keeps both offsets without creating a short course in %s", source => {
    for (const input of views(source)) {
      const before = structuredClone(input);
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members.map(m => m.schedule?.recurrence)).toMatchObject([
        { anchors: ["ACM"], offset: 30 }, { anchors: ["ACV"], offset: 60 }
      ]);
      expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 1]);
      expect(nextDueDoses(input, query).map(t => t.slice(11, 16))).toEqual(["07:30", "17:00"]);
      expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(2);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/30 minutes before breakfast.*1 hour before dinner/);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/ก่อนอาหารเช้า 30 นาที.*ก่อนอาหารเย็น 1 ชั่วโมง/);
      expect(input).toEqual(before);
    }
  });

  it("preserves the minimum on the second event without assigning an exact time", () => {
    for (const input of views("Take 1 tablet 30 minutes before breakfast and after dinner at least 60 minutes")) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members.map(m => m.schedule?.recurrence)).toMatchObject([
        { anchors: ["ACM"], offset: 30 }, { anchors: ["PCV"], offsetMin: 60 }
      ]);
      expect(members[1].schedule?.recurrence?.offset).toBeUndefined();
      expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "timing-required" }));
      expect(() => calculateTotalUnits({ ...query, dosage: input }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

  it.each([["for 60 minutes", 60, "min"], ["7 days", 7, "d"]] as const)(
    "retains a shared offset beside the course %s", (tail, duration, durationUnit) => {
      const parsed = parseSig("Take 1 tablet 30 minutes before breakfast and before dinner " + tail);
      expect(parsed.meta.canonical.clauses).toHaveLength(1);
      expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({
        when: ["ACM", "ACV"], offset: 30, duration, durationUnit
      });
    });

  it.each(["", " for 5 days", " until next appointment"])(
    "retains the separate terminal action after the second event and '%s'", tail => {
      const source = "Take 1 tablet 30 minutes before breakfast and before dinner 60 minutes" + tail + ", then stop";
      for (const input of views(source)) {
        const members = importCanonicalCourse(input).stages[0].administrations;
        expect(members.map(m => m.schedule?.recurrence?.offset)).toEqual([30, 60]);
        const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(english.match(/\bstop\b/gi)).toHaveLength(1);
        expect(thai.match(/หยุด/g)).toHaveLength(1);
        expect(english).toMatch(/1 hour before dinner.*stop/i);
        if (tail) expect(english.toLowerCase()).toContain(tail.trim());
      }
    });

  it.each([
    "30 minutes before breakfast and before dinner 60 minutes",
    "30 minutes before breakfast and 60 minutes before dinner"
  ])("shares a single guarded cessation across the selected events in %s", events => {
    const source = "Take 1 tablet " + events + ". Stop if dizzy.";
    for (const input of views(source)) {
      const before = structuredClone(input);
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members.map(m => m.schedule?.recurrence?.offset)).toEqual([30, 60]);
      const ids = members.map(m => {
        const graph = m.syntax?.instructionGraph!;
        expect(graph.actions).toHaveLength(1);
        expect(graph.actions[0].predicate.semanticClass).toBe("stop");
        expect(graph.relations).toMatchObject([{ kind: "if", text: "if dizzy", toActionIndex: 0 }]);
        return graph.actions[0].authoredOccurrenceId;
      });
      expect(ids[0]).toBeTruthy();
      expect(ids[0]).toBe(ids[1]);
      expect(nextDueDoses(input, query).map(t => t.slice(11, 16))).toEqual(["07:30", "17:00"]);
      expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(2);
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(english.match(/\bstop\b/gi)).toHaveLength(1);
      expect(english).toMatch(/1 hour before dinner\. Stop if dizzy\.$/);
      expect(thai.match(/หยุด/g)).toHaveLength(1);
      expect(thai).toMatch(/ก่อนอาหารเย็น 1 ชั่วโมง\. หยุดใช้ถ้าเวียนศีรษะ\.$/);
      expect(input).toEqual(before);
    }
  });

  it("retains both separately authored stop conditions even with the same action head", () => {
    const source = "Take 1 tablet 30 minutes before breakfast and before dinner 60 minutes. Stop if dizzy. Stop if fever.";
    for (const input of views(source)) {
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(english.match(/\bstop\b/gi)).toHaveLength(2);
      expect(english).toMatch(/Stop if dizzy; stop if fever\.$/);
      expect(thai.match(/หยุด/g)).toHaveLength(2);
      expect(thai).toMatch(/หยุดใช้ถ้าเวียนศีรษะ; หยุดใช้ถ้ามีไข้\.$/);
    }
  });
});
