import { describe, expect, it } from "vitest";

import { AdviceArgumentRole, AdviceRelation, formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const views = (parsed: ReturnType<typeof parseSig>) => [
  parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)
];

describe("FULL626717 modifier-led coordinated procedure ownership", () => {
  const fixtures: any[] = [
    {"id":"B04-modifier-led-coordinated-procedure","finding":"B04","kind":"inline-condition","expectedClinical":"Rinse 10 mL for 30 seconds twice daily with its authored Before-08:00 limit, then perform the coordinated Spit-out action. Retain immediacy on Spit when authored; it must not detach the clock from Rinse.","source":"Rinse 10 mL for 30 seconds twice daily before 8 am and immediately spit out","sourceR5Projection":"parsed-fhir-with-course","expected":{"rinseAmount":{"value":10,"unit":"mL"},"elapsed":{"value":30,"unit":"s"},"frequency":2,"period":1,"periodUnit":"d","clock":"08:00","clockRelation":"before","secondAction":"spit","immediacy":true}},
    {"id":"B04-bare-coordinated-procedure-control","finding":"B04","kind":"inline-condition","expectedClinical":"Rinse 10 mL for 30 seconds twice daily with its authored Before-08:00 limit, then perform the coordinated Spit-out action. Retain immediacy on Spit when authored; it must not detach the clock from Rinse.","source":"Rinse 10 mL for 30 seconds twice daily before 8 am and spit out","sourceR5Projection":"parsed-fhir-with-course","expected":{"rinseAmount":{"value":10,"unit":"mL"},"elapsed":{"value":30,"unit":"s"},"frequency":2,"period":1,"periodUnit":"d","clock":"08:00","clockRelation":"before","secondAction":"spit","immediacy":false}}
  ];

  it.each(fixtures)("$id", fixture => {
    const original = structuredClone(fixture), parsed = parseSig(fixture.source), parsedBefore = structuredClone(parsed);
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input), courseBefore = structuredClone(course);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], actions = member.syntax!.instructionGraph!.actions;
      const rinse = actions.find(action => action.predicate.lemma === "rinse")!;
      const spit = actions.find(action => action.predicate.lemma === "spit")!;
      expect(rinse).toBeDefined();
      expect(spit).toBeDefined();
      expect(member.amounts?.[0].quantity).toMatchObject(fixture.expected.rinseAmount);
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(rinse.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Duration,
        quantity: expect.objectContaining(fixture.expected.elapsed) }));
      const time = rinse.args.find(arg => arg.role === AdviceArgumentRole.Time)!;
      expect(time).toMatchObject({ relation: AdviceRelation.Before, text: "8 am" });
      expect(time.normalized).toMatch(/^08:00(?::00)?$/u);
      if (fixture.expected.immediacy) expect(spit.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Time, conceptId: "immediacy"
      }));
      else expect(spit.args.some(arg => arg.conceptId === "immediacy")).toBe(false);
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain("08:00");
        expect(text).toMatch(locale === "en" ? /\bbefore\b/iu : /ก่อน/u);
        expect(text).toMatch(locale === "en" ? /\bspit out\b/iu : /บ้วนทิ้ง/u);
        const rinseStart = text.search(locale === "en" ? /\bRinse\b/iu : /ล้าง/u);
        const spitStart = text.search(locale === "en" ? /\bspit out\b/iu : /บ้วนทิ้ง/u);
        expect(rinseStart).toBeGreaterThanOrEqual(0);
        expect(spitStart).toBeGreaterThan(rinseStart);
        const rinseText = text.slice(rinseStart, spitStart), spitText = text.slice(spitStart);
        const duration = locale === "en" ? /(?<!\d)30 seconds\b/iu : /(?<!\d)30 วินาที/u;
        expect(rinseText).toMatch(duration);
        expect(spitText).not.toMatch(duration);
        const beforeEight = locale === "en" ? /\bbefore\s+08:00(?::00)?(?![\d:])/iu
          : /ก่อน\s*08:00(?::00)?(?![\d:])/u;
        expect(rinseText).toMatch(beforeEight);
        expect(spitText).not.toMatch(beforeEight);
        const immediate = locale === "en" ? /\bimmediately\b/iu : /ทันที/u;
        expect(rinseText).not.toMatch(immediate);
        if (fixture.expected.immediacy) expect(spitText).toMatch(immediate);
        else expect(text).not.toMatch(immediate);
      }
      expect(course.instruction).toBe(fixture.source);
      expect(input).toStrictEqual(before);
      expect(course).toStrictEqual(courseBefore);
    }
    expect(parsed).toStrictEqual(parsedBefore);
    expect(fixture).toStrictEqual(original);
  });
});
