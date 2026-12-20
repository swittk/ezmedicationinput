import { describe, expect, it } from "vitest";
import { parseClauseSign } from "../src/parser";
import { calculateTotalUnits, formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src/index";
import { AdviceArgumentRole, type ParseOptions } from "../src/types";

const activityOptions: ParseOptions = { instructionConceptMap: {
  physiotherapy: { role: AdviceArgumentRole.Activity, display: "physiotherapy",
    coding: { system: "https://example.test/procedures", code: "physiotherapy" },
    i18n: { en: "physiotherapy", th: "กายภาพบำบัด" } }
} };

describe("selected clause cover ownership", () => {
  it.each([
    { source: "Take metformin 1 tablet daily", options: {}, frequency: 1, omitted: [1] },
    { source: "รับประทานครั้งละ 1 เม็ด ยาเมตฟอร์มิน วันละ 2 ครั้ง",
      options: { locale: "th" }, frequency: 2, omitted: [5, 6, 7] }
  ])("preserves partial medication facts across an opaque nominal: $source", fixture => {
    const sign = parseClauseSign(fixture.source, fixture.options)!;
    expect(sign.synsem.head.method?.verb).toBe("take");
    expect(sign.synsem.head.dose).toMatchObject({ value: 1, unit: "tab" });
    expect(sign.synsem.head.schedule).toMatchObject({ frequency: fixture.frequency, period: 1, periodUnit: "d" });
    const order = sign.tokens.map(token => token.index);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const index of fixture.omitted) expect(sign.consumedTokenIndices).not.toContain(index);
    const parsed = parseSig(fixture.source, fixture.options), snapshot = JSON.stringify(parsed);
    expect(importCanonicalCourse(parsed.meta.canonical.course!).instruction).toBe(fixture.source);
    for (const locale of ["en", "th"]) expect(formatSig(parsed.meta.canonical.course!, "long",
      { locale, realizationMode: "normalized" })).toBeTruthy();
    expect(JSON.stringify(parsed)).toBe(snapshot);
  });

  it("keeps a selected occurrence count distinct from a bare medication amount", () => {
    const source = "with dinner for 3 doses";
    const sign = parseClauseSign(source)!;
    expect(sign.synsem.head.schedule).toMatchObject({ when: ["CV"], count: 3 });
    expect(sign.synsem.head.dose).toBeUndefined();
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence).toMatchObject({ anchors: ["CV"], count: 3 });
      expect(member.amounts ?? []).toEqual([]);
    }
    expect(parseClauseSign("3 doses")!.synsem.head.dose).toMatchObject({ value: 3, unit: "dose" });
  });

  it("does not detach a clock from an unconsumed phase governor", () => {
    const source = "Take 1 tablet daily until the end of physiotherapy at 10 am";
    const sign = parseClauseSign(source, activityOptions)!;
    expect(sign.synsem.head.method?.verb).toBe("take");
    expect(sign.synsem.head.dose).toMatchObject({ value: 1, unit: "tab" });
    expect(sign.synsem.head.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(sign.synsem.head.schedule?.timeOfDay ?? []).toEqual([]);
    const parsed = parseSig(source, activityOptions), snapshot = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(members[0].schedule?.recurrence?.clocks ?? []).toEqual([]);
      expect(course.instruction).toBe(source);
      for (const locale of ["en", "th"]) expect(formatSig(input, "long",
        { locale, realizationMode: "normalized" })).toBeTruthy();
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(snapshot);
  });

  it.each([".", ","])("preserves a closed safety condition across %s", punctuation => {
    const source = `Take 1 tablet daily${punctuation} If dizzy, call the clinic.`;
    const parsed = parseSig(source);
    for (const wire of [parsed.meta.canonical.course!, parsed.fhir, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const copy = JSON.parse(JSON.stringify(wire));
      const rows = importCanonicalCourse(copy).stages.flatMap(s => s.administrations);
      const medication = rows[0], contact = rows.find(row => row.syntax?.instructionGraph?.actions.some(a => a.predicate.lemma === "call"));
      expect(medication.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(medication.schedule?.recurrence).toMatchObject({ frequency: 1, periodUnit: "d" });
      expect(medication.asNeeded).not.toBe(true);
      expect(contact?.syntax?.instructionGraph).toMatchObject({
        actions: [{ predicate: { lemma: "call" } }], relations: [{ kind: "if", toActionIndex: 0, condition: { text: "dizzy" } }]
      });
      expect(calculateTotalUnits({ dosage: copy, durationValue: 1, durationUnit: "d",
        from: "2026-10-21T00:00:00Z", orderedAt: "2026-10-21T00:00:00Z", timeZone: "UTC" }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(formatSig(copy, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/^Take 1 tablet orally once daily[.;] If dizzy, call the clinic\.$/u);
      expect(formatSig(copy, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/^รับประทานครั้งละ 1 เม็ด วันละครั้ง[.;] ถ้าเวียนศีรษะให้โทรติดต่อคลินิก\.$/u);
    }
  });

  it("retains the polarity of a selected procedure", () => {
    const source = "Take 1 tablet and do not chew the tablet.";
    const parsed = parseSig(source);
    expect(formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Take 1 tablet orally. Do not chew the tablet.");
    expect(formatSig(parsed.meta.canonical.course!, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("รับประทานครั้งละ 1 เม็ด. ห้ามเคี้ยวยาเม็ด.");
  });

  it("keeps action-only and time-only inputs usable", () => {
    const call = parseClauseSign("Call the clinic.")!.synsem;
    expect(call.valence.instructionActions).toMatchObject([{
      predicate: { lemma: "call", semanticClass: "communicate" },
      args: [{ role: AdviceArgumentRole.Object, conceptId: "clinic" }]
    }]);
    expect(call.head.dose).toBeUndefined();
    expect(call.head.schedule).toBeUndefined();
    expect(parseClauseSign("Morning")?.synsem.head.schedule?.when).toEqual(["MORN"]);
  });
});
