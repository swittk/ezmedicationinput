import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";
import { lexInput } from "../src/lexer/lex";

const query = { from: "2026-10-21T01:00:00Z", orderedAt: "2026-10-21T01:00:00Z",
  timeZone: "UTC", limit: 4, durationValue: 1, durationUnit: "d" as const };

describe("clock and measured amount boundaries", () => {
  it.each([
    ["Take 1 tab at 08:30–2tabs at 20:30", 2],
    ["Take 1 tab at 08:30—2 tabs at 20:30", 2],
    ["Take 1 tab at 08:30-0.50 tabs at 20:30", 0.5],
    ["Take 1 tab at 08.30 – 0.50 tabs at 20.30", 0.5],
    ["Take 1 tab at 8:30 am –2 tablets at 8:30 pm", 2],
    ["Take 1 tab at 08:30, 0.50 zunit at 20:30", 0.5],
    ["Take 1 tab at 08:30 and 0.50 tablets at 20:30", 0.5],
    ["กิน 1 เม็ด เวลา 08:30 –2 เม็ด เวลา 20:30", 2],
    ["กิน 1 เม็ด เวลา 08.30, 0.50 เม็ด เวลา 20.30", 0.5]
  ] as const)("associates each quantity with its own time in %s", (source, second) => {
    const options = { unitMap: { zunit: "tab" } };
    for (const token of lexInput(source, options))
      expect(source.slice(token.sourceStart, token.sourceEnd)).toBe(token.sourceText);
    const parsed = parseSig(source, options);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations.map(m => [m.amounts?.[0]?.quantity?.value,
        m.schedule?.recurrence?.clocks])).toEqual([[1, ["08:30:00"]], [second, ["20:30:00"]]]);
      expect(nextDueDosesDetailed(input, query).map(d => [d.time.slice(8, 16),
        d.administration.amounts?.[0]?.quantity?.value])).toEqual([
        ["21T08:30", 1], ["21T20:30", second], ["22T08:30", 1], ["22T20:30", second]
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 1 + second, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain(second + " tablets orally at 8:30 pm");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain(second + " เม็ด เวลา 20:30");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["00:50", "0.50", "00.50 น."])("retains the complete clock list ending in %s", time => {
    const parsed = parseSig("Take 1 tablet at 08:30, " + time);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].schedule?.timeOfDay).toEqual(["08:30:00", "00:50:00"]);
  });

  it.each(["30 minutes before 20:30", "1 week", "2 times per day"])(
    "requires positive evidence for a second measured dose before %s", tail => {
      const p = parseSig("Take 1 tablet at 08:30 – " + tail);
      for (const input of [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)),
        JSON.parse(JSON.stringify(p.fhirNext))]) {
        const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
        expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([1]);
      }
    });

  it.each([
    "Take 1 tablet at 08:30 – 2.50 unknown at 20:30",
    "Take 1 tablet at 08:30 –2.50 drax at 20:30",
    "Take 1 tablet at 08:30, 2 drax at 20:30",
    "Take 1 tablet at 08:30 and 2.50 zunit at 20:30",
    "กิน 1 เม็ด เวลา 08:30 และ 2 zunit เวลา 20:30"
  ])("requires a registered unit for the unresolved timed nominal in %s", source => {
    const p = parseSig(source, { assumeSingleDiscreteDose: true, context: { dosageForm: "tablet" } });
    expect(p.warnings.some(message => message.includes("unrecognized"))).toBe(true);
    const clauses = p.meta.canonical.clauses;
    expect(clauses).toHaveLength(2);
    expect(clauses[1].dose).toBeUndefined();
    expect(clauses[1].schedule).toBeUndefined();
    expect(clauses[1].provisionalSchedule?.timeOfDay).toEqual(["20:30:00"]);
    const nominal = source.match(/(2(?:[.]50)? (?:unknown|drax|zunit))/)![0];
    for (const input of [p.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course))),
      JSON.parse(JSON.stringify(p.fhirNext))]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
      expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([1, undefined]);
      expect(members[1].amounts?.[0]?.quantity?.unit).toBeUndefined();
      expect(nextDueDosesDetailed(input, query).map(d => d.time.slice(8, 16)))
        .toEqual(["21T08:30", "22T08:30", "23T08:30", "24T08:30"]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrow();
      for (const locale of ["en", "th"]) {
        const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(label).toContain(nominal);
        expect(label).toContain("20:30");
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("a coordinated elapsed measure after a medication clock", () => {
  it.each([
    ["Take 1 tablet at 08:30 – ", "2.50 minutes at 20:30"],
    ["Take 1 tablet at 08:30 and ", "2.50 hours at 20:30"],
    ["Take 1 tablet at 08:30, ", "2.50 minutes at 20:30"],
    ["Take 1 tablet at 08:30 — ", "0.50 hour at 20:30"],
    ["Take 1 tablet at 08:30 - ", "2.50 minutes before 20:30"],
    ["Take 1 tablet at 08:30, ", "30 minutes at 8:30 pm"],
    ["Take 1 tablet at 08:30 and ", "2.50 hours"],
    ["กิน 1 เม็ด เวลา 08:30 และ ", "2.50 นาที เวลา 20:30"],
    ["กิน 1 เม็ด เวลา 08:30 – ", "2.50 ชั่วโมง เวลา 20:30"]
  ])("retains the ungoverned phrase in %s%s without adding a dose or course", (head, measure) => {
    const parsed = parseSig(head + measure);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.instruction).toBe(head + measure);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      expect(course.stages[0].administrations[0].schedule?.recurrence?.clocks).toEqual(["08:30:00"]);
      expect(nextDueDosesDetailed(input, query).map(d => d.time.slice(8, 16)))
        .toEqual(["21T08:30", "22T08:30", "23T08:30", "24T08:30"]);
      expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 1, unit: "tab" });
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).split(measure)).toHaveLength(2);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});
