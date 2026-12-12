import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse,
  toFhirR5Dosages, type ParseOptions
} from "../src";

const options: ParseOptions = {
  instructionConceptMap: {
    physiotherapy: {
      role: AdviceArgumentRole.Activity,
      display: "physiotherapy",
      coding: { system: "https://example.test/procedures", code: "physiotherapy" },
      i18n: { en: "physiotherapy", th: "กายภาพบำบัด" }
    }
  }
};

function views(parsed: ReturnType<typeof parseSig>) {
  return [
    parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))
  ];
}

function assertDailyBoundary(source: string, boundary: string, clock?: string, parseOptions: ParseOptions = options) {
  const parsed = parseSig(source, parseOptions);
  const saved = JSON.stringify(parsed);
  const span = { start: source.indexOf("until"), end: source.length, text: boundary };
  expect(parsed.meta.canonical.clauses.flatMap(clause => clause.evidence ?? [])
    .flatMap(evidence => evidence.spans ?? [])).toContainEqual(span);
  for (const input of views(parsed)) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.instruction).toBe(source);
    const administrations = course.stages.flatMap(stage => stage.administrations);
    expect(administrations).toHaveLength(1);
    const administration = administrations[0];
    expect(administration.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(administration.schedule?.recurrence).toMatchObject({
      frequency: 1, period: 1, periodUnit: "d"
    });
    expect(administration.phaseEnd).toMatchObject({ description: boundary });
    const rows = projectCanonicalCourse(course).fhir;
    expect(rows).toHaveLength(1);
    expect(rows[0].timing?.repeat?.timeOfDay ?? []).toEqual(clock ? [clock] : []);
    expect(rows[0].timing?.repeat?.when ?? []).toEqual([]);
    expect(JSON.stringify(input)).toBe(before);
  }
  expect(JSON.stringify(parsed)).toBe(saved);
  return parsed;
}

describe("selected course-end nominal ownership", () => {
  it.each([
    "the end of physiotherapy",
    "the end of the physiotherapy",
    "physiotherapy ends"
  ])("keeps the clock inside an unresolved event phase: %s", nominal => {
    const boundary = "until " + nominal + " at 10 am";
    const source = "Take 1 tablet daily " + boundary;
    const parsed = assertDailyBoundary(source, boundary);
    for (const input of views(parsed)) {
      const administration = importCanonicalCourse(input).stages[0].administrations[0];
      expect(administration.phaseEnd?.anchor).toBe("unresolved");
      expect(administration.phaseEnd?.contextCode).toBeUndefined();
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.toLowerCase()).toContain(boundary);
        expect(text).not.toContain("10:00");
      }
    }
  });

  it("retains an independent medication clock before the unresolved course end", () => {
    const boundary = "until the end of physiotherapy at 10 am";
    const source = "Take 1 tablet daily at 8 am " + boundary;
    const parsed = assertDailyBoundary(source, boundary, "08:00:00");
    for (const input of views(parsed)) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].phaseEnd?.anchor).toBe("unresolved");
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.toLowerCase()).toContain(boundary);
      expect(en).toContain("8:00 am");
      expect(th).toContain(boundary);
      expect(th).toContain("8:00");
    }
  });

  it("keeps a directly named activity clock in the boundary", () => {
    const boundary = "until physiotherapy at 10 am";
    const parsed = assertDailyBoundary("Take 1 tablet daily " + boundary, boundary);
    for (const input of views(parsed)) {
      const selectedBoundary = importCanonicalCourse(input).stages[0].administrations[0].phaseEnd;
      expect(selectedBoundary).toMatchObject({
        anchor: "coded-event", description: boundary,
        contextCode: { text: "physiotherapy at 10 am", coding: [{
          system: "https://example.test/procedures", code: "physiotherapy",
          display: "physiotherapy", i18n: { en: "physiotherapy", th: "กายภาพบำบัด" }
        }] }
      });
      expect(selectedBoundary?.contextCode?.i18n).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.toLowerCase()).toContain(boundary);
      expect(en).not.toContain("10:00");
    }
  });

  it.each([
    "the end of dressing change",
    "the end of the dressing change"
  ])("keeps a declared workflow nominal inside its unresolved phase: %s", nominal => {
    const boundary = "until " + nominal + " at 10 am";
    const source = "Take 1 tablet daily at 8 am " + boundary;
    const parsed = assertDailyBoundary(source, boundary, "08:00:00", {});
    for (const input of views(parsed)) {
      const administration = importCanonicalCourse(input).stages[0].administrations[0];
      expect(administration.phaseEnd?.anchor).toBe("unresolved");
      expect(administration.phaseEnd?.contextCode).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.toLowerCase()).toContain(boundary);
      expect(th).toContain(boundary);
      expect(en).toContain("8:00 am");
      expect(th).toContain("8:00");
      expect(en).not.toContain("10:00");
      expect(th).not.toContain("10:00");
    }
  });

  it("lets a complete configured Activity retain precedence over a phase-shaped surface", () => {
    const source = "Take 1 tablet daily until the end of physiotherapy";
    const configured: ParseOptions = { instructionConceptMap: {
      ...options.instructionConceptMap,
      "end of physiotherapy": {
        role: AdviceArgumentRole.Activity, display: "end of physiotherapy",
        coding: { system: "https://example.test/procedures", code: "physiotherapy-completion" },
        i18n: { en: "end of physiotherapy", th: "สิ้นสุดกายภาพบำบัด" }
      }
    } };
    const parsed = parseSig(source, configured);
    for (const input of views(parsed)) {
      const course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      expect(course.stages[0].administrations[0].phaseEnd).toMatchObject({
        anchor: "coded-event",
        contextCode: {
          coding: [{ system: "https://example.test/procedures", code: "physiotherapy-completion" }],
          i18n: { en: "end of physiotherapy", th: "สิ้นสุดกายภาพบำบัด" }
        }
      });
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("สิ้นสุดกายภาพบำบัด");
    }
  });

  it("preserves the provider identity and both labels for an unqualified activity", () => {
    const boundary = "until physiotherapy";
    const parsed = assertDailyBoundary("Take 1 tablet daily " + boundary, boundary);
    for (const input of views(parsed)) {
      const administration = importCanonicalCourse(input).stages[0].administrations[0];
      expect(administration.phaseEnd).toMatchObject({
        anchor: "coded-event",
        contextCode: {
          coding: [{ system: "https://example.test/procedures", code: "physiotherapy" }],
          i18n: { en: "physiotherapy", th: "กายภาพบำบัด" }
        }
      });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("Until physiotherapy");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("จนถึงกายภาพบำบัด");
    }
  });

  it("keeps a complete configured clock-qualified event as its own coded boundary", () => {
    const nominal = "physiotherapy at 10 am";
    const configured: ParseOptions = { instructionConceptMap: {
      ...options.instructionConceptMap,
      [nominal]: { role: AdviceArgumentRole.Activity, display: nominal,
        coding: { system: "https://example.test/procedures", code: "physiotherapy-10" },
        i18n: { en: nominal, th: "กายภาพบำบัดเวลา 10 นาฬิกา" } }
    } };
    const parsed = parseSig("Take 1 tablet daily until " + nominal, configured);
    for (const input of views(parsed)) {
      const saved = JSON.stringify(input), administration = importCanonicalCourse(input).stages[0].administrations[0];
      expect(administration.phaseEnd).toMatchObject({ anchor: "coded-event", contextCode: {
        coding: [{ system: "https://example.test/procedures", code: "physiotherapy-10" }]
      } });
      expect(administration.schedule?.recurrence?.clocks).toBeUndefined();
      expect(administration.phaseEnd?.description).toBe("until " + nominal);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

});
