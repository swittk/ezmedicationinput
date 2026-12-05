import { describe, expect, it } from "vitest";
import { parseClauseSign } from "../src/parser";
import { selectedActionOrigin } from "../src/hpsg/action-binding";
import {
  calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse
} from "../src/index";

describe("prepared use beside a measured Activity offset", () => {
  const query = {
    orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
  };

  it.each([
    { source: "Dissolve 1 tablet in water and drink 30 minutes before dialysis immediately BID", paired: true },
    { source: "ละลาย 1 เม็ดในน้ำ แล้วดื่ม 30 นาทีก่อนฟอกไตทันที วันละ 2 ครั้ง", paired: true },
    { source: "Dissolve 1 tablet in water and drink immediately 30 minutes before dialysis BID", paired: false },
    { source: "ละลาย 1 เม็ดในน้ำ แล้วดื่มทันที 30 นาทีก่อนฟอกไต วันละ 2 ครั้ง", paired: false }
  ])("preserves the local offset without an extra administration: $source", ({ source, paired }) => {
    const parsed = parseSig(source), original = JSON.stringify(parsed), native = parsed.meta.canonical.course!;
    const selected = parseClauseSign(source)!.synsem;
    const event = selected.cont.eventSelections?.find(value =>
      value.daughters.some(daughter => daughter.nominal.temporalActivity));
    expect(event?.representation).toBe("instruction");
    expect(event?.daughters[0].quantity).toMatchObject({ value: 30, unit: "min" });
    expect(event?.daughters[0].nominal.temporalActivity?.coding?.code).toBe("108241001");
    expect(selectedActionOrigin(event!.owner!)).toBe(
      selectedActionOrigin(selected.head.dose!.actionBinding!.administration!));
    const normalized = (input: Parameters<typeof formatSig>[0], locale: "en" | "th") =>
      formatSig(input, "long", { locale, realizationMode: "normalized" });
    for (const input of [native, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0], rows = projectCanonicalCourse(course).fhir;
      expect(course.stages).toHaveLength(1);
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(rows[0].timing?.repeat?.when).toBeUndefined();
      expect(rows[0].timing?.repeat?.boundsDuration).toBeUndefined();
      expect(member.schedule?.recurrence?.activityTiming).toBeUndefined();
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "tab", quantityKind: "scheduled" });
      const use = member.syntax?.instructionGraph?.actions.find(frame => frame.predicate.lemma === "drink");
      expect(use?.args).toContainEqual(expect.objectContaining({ role: "time", conceptId: "immediacy" }));
      if (paired) {
        expect(use?.args).toContainEqual(expect.objectContaining({
          role: "duration", relation: "before", quantity: { value: 30, unit: "min" }
        }));
        expect(use?.args).toContainEqual(expect.objectContaining({
          role: "activity", relation: "before", conceptId: "dialysis-procedure"
        }));
      }
      for (const locale of ["en", "th"] as const) {
        const text = normalized(input, locale);
        expect(text.match(/30/gu)).toHaveLength(1);
        expect(text).toMatch(/before|ก่อน/u);
        expect(text.match(/immediately|ทันที/gu)).toHaveLength(1);
        expect(text).toBe(normalized(native, locale));
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});
