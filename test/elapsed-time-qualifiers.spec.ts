import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";
import { parseClauseSign } from "../src/parser";

describe("elapsed adjuncts and directional clock qualifiers", () => {
  const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 7 };
  const morning = Array.from({ length: 7 }, (_, i) => "2026-12-0" + (i + 1) + "T08:00:00+00:00");

  function check(source: string, verify: (input: Parameters<typeof formatSig>[0]) => void) {
    const p = parseSig(source), saved = JSON.stringify(p);
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view)), before = JSON.stringify(input);
      verify(input);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(p)).toBe(saved);
  }

  it.each([
    "30 minutes before 8 pm", "30 min after 8 pm", "30 minutes at 20:00", "30 minutes at bedtime",
    "half an hour at bedtime", "half an hour if needed", "half an hour if needed at 20:00",
    "30 minutes if needed for pain", "half an hour prn pain at bedtime", "30 minutes before 8 pm if needed"
  ])("keeps the initial dose independent of %s", note => {
    for (const course of ["", " for 7 days then as needed"]) {
      const source = "Take 1 tablet at 08:00 and " + note + course + ".";
      check(source, input => {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual(course ? [1, 1] : [1]);
        expect(members.map(m => !!m.asNeeded)).toEqual(course ? [false, true] : [false]);
        expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
        for (const locale of ["en", "th"]) {
          const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(label.toLowerCase().split(note)).toHaveLength(2);
        }
        expect(nextDueDoses(input, query)).toEqual(morning);
        expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 7, unit: "tab", quantityKind: "scheduled" });
        if (course) expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 14, durationUnit: "d" }))
          .toThrow(/frequency|dosing time/iu);
      });
    }
  });

  it.each(["30 นาที เมื่อจำเป็น", "30 นาที เวลา 20:00", "30 นาที ก่อน 20 นาฬิกา"])(
    "preserves the seven-day course beside %s", note => {
      check("กิน 1 เม็ด เวลา 08:00 และ " + note + " นาน 7 วัน", input => {
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).split(note)).toHaveLength(2);
        expect(nextDueDoses(input, { ...query, limit: 10 })).toEqual(morning);
        expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 14, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 7, unit: "tab" });
      });
    });

  it.each([
    ["Take 1 tablet before 8 pm.", "before", "ก่อน"],
    ["Take 1 tablet after 20:00.", "after", "หลัง"],
    ["กิน 1 เม็ด หลัง 20 นาฬิกา", "after", "หลัง"]
  ])("keeps a bound Clock on its actual primary Action in %s", (source, relation, th) => {
    const valence = parseClauseSign(source).synsem.valence;
    const clock = valence.temporal!.clocks![0];
    expect(clock).toMatchObject({ relation, values: ["20:00:00"], selectedScope: "procedure" });
    expect(clock.owner).toBe(valence.instructionActions![0]);
    check(source, input => {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain(relation + " 20:00:00");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(th + "20:00:00");
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: "d" }))
        .toThrow(/frequency|dosing time/iu);
    });
  });

  it.each(["Take 1 tab before 2 pm, 2 tabs after 8 pm.", "Take 1 tablet before 14:00 and 2 tablets after 20:00."])(
    "keeps each local restriction without scheduling either boundary in %s", source => {
      check(source, input => {
        const members = importCanonicalCourse(input).stages[0].administrations;
        expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
        for (const member of members) expect(member.schedule?.recurrence?.clocks).toBeUndefined();
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toMatch(/1 tablet before 14:00:00.*2 tablets.*after 20:00:00/iu);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toMatch(/1 เม็ดก่อน14:00:00.*2 เม็ด.*หลัง20:00:00/u);
        expect(nextDueDoses(input, query)).toEqual([]);
        expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: "d" }))
          .toThrow(/frequency|dosing time/iu);
      });
    });

  it("keeps both sides of an explicit alternative in review wording", () => {
    check("Take 1 tablet before 2 pm or after 8 pm.", input => {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("before 2 pm or after 8 pm");
      expect(nextDueDoses(input, query)).toEqual([]);
    });
  });
});

it("keeps independently grounded doses and relative times across authored sentences", () => {
  const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 7 };
  const parsed = parseSig("Take 1 tablet after 08:00, 2 tablets at 10:00. Take 3 tablets after 14:00, 4 tablets at 20:00.");
  for (const view of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const input = JSON.parse(JSON.stringify(view));
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, 2, 3, 4]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/1 tablet after 08:00:00.*2 tablets.*10:00.*3 tablets after 14:00:00.*4 tablets.*8:00 pm/isu);
    const due = nextDueDoses(input, query);
    expect(due.length).toBeGreaterThan(0);
    for (const date of due) expect(date).toMatch(/T(?:10|20):00:00/u);
  }
});

it.each([
  ["Take 1 zunit at 08:00 and half an hour before 20:00.", [1], [["08:00:00"]]],
  ["Take 1 zunit at 08:00 and 0.5 zunit at 20:00.", [1, 0.5], [["08:00:00"], ["20:00:00"]]]
] as const)("keeps the measured and elapsed readings distinct on fresh wires for %s", (source, quantities, clocks) => {
  const parsed = parseSig(source, { unitMap: { zunit: "tab" } });
  const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  for (const input of [parsed.meta.canonical.course!, wire(parsed.fhir), wire(parsed.fhirNext),
    wire(toFhirR5Dosages(parsed.fhir, parsed.course))]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual(quantities);
    expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual(clocks);
    if (quantities.length === 1) expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/half an hour before 20:00/iu);
  }
});
