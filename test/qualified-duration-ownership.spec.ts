import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src/index";
import { getQuantityComparator } from "../src/fhir-quantity-operator";
import { AdviceArgumentRole } from "../src/types";

describe("qualified temporal duration ownership", () => {
  it.each([
    { source: "Take 1 tablet BID for about 7 days", value: 7, unit: "d", comparator: "~" },
    { source: "Take 1 tablet daily for about one week", value: 1, unit: "wk", comparator: "~" },
    { source: "Take 1 tablet BID for approximately 7 days", value: 7, unit: "d", comparator: "~" },
    { source: "Take 1 tablet BID for at least 7 days", value: 7, unit: "d", comparator: ">=" },
    { source: "Take 1 tablet BID for at most 7 days", value: 7, unit: "d", comparator: "<=" },
    { source: "กิน 1 เม็ด วันละ 2 ครั้ง เป็นเวลาประมาณ 7 วัน", value: 7, unit: "d", comparator: "~" },
    { source: "For about 7 days take 1 tablet BID", value: 7, unit: "d", comparator: "~" },
    { source: "Take 1 tablet BID about 7 days", value: 7, unit: "d", comparator: "~" }
  ])("retains the course comparator without a PRN indication: $source", fixture => {
    const parsed = parseSig(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      expect(course.stages[0].end).toBeUndefined();
      const member = course.stages[0].administrations[0];
      const length = member.schedule?.recurrence?.courseLength;
      expect(length?.value).toBe(fixture.value);
      expect(length?.code ?? length?.unit).toBe(fixture.unit);
      expect(getQuantityComparator(length)).toBe(fixture.comparator);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].asNeededBoolean).not.toBe(true);
      expect(rows[0].asNeededCodeableConcept).toBeUndefined();
      expect(getQuantityComparator(rows[0].timing?.repeat?.boundsDuration)).toBe(fixture.comparator);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).not.toMatch(/as needed|เมื่อมีอาการ/iu);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { source: "Rinse mouth with water for about 30 seconds", dose: undefined },
    { source: "Rinse mouth 15 mL for about 30 seconds after breakfast", dose: 15 }
  ])("keeps the approximate duration on its rinse action: $source", fixture => {
    const parsed = parseSig(fixture.source);
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions).toHaveLength(1);
    expect(graph.actions[0].predicate.lemma).toBe("rinse_mouth");
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Duration,
      quantity: { value: 30, unit: "s", comparator: "~" }
    }));
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].asNeededBoolean).not.toBe(true);
      expect(rows[0].asNeededCodeableConcept).toBeUndefined();
      if (fixture.dose === undefined) expect(rows[0].doseAndRate).toBeUndefined();
      else expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: fixture.dose, unit: "mL" });
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(text).toContain("approximately 30 seconds");
      expect(text).not.toContain("as needed");
      expect(text).not.toContain("use the medication");
    }
  });

  it("does not infer an exact cycle from an approximate active duration", () => {
    const source = "Take 1 tablet daily for about 7 days then stop for 7 days then repeat";
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0].schedule?.repeatCycle).toBeUndefined();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      expect(course.stages[0].end).toBeUndefined();
      expect(course.stages[0].administrations[0].schedule?.recurrence?.courseLength)
        .toMatchObject({ value: 7, comparator: "~" });
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(text).toContain("stop for 7 days");
      expect(text).toContain("repeat");
      expect(text).not.toContain("every 14 days");
      for (const row of projectCanonicalCourse(course).fhir) expect(row.asNeededBoolean).not.toBe(true);
    }
  });

  it("keeps an approximate hold separate from the following medication course", () => {
    const parsed = parseSig("Hold for about 7 days then take 1 tablet daily");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      for (const stage of course.stages) {
        expect(stage.end).toBeUndefined();
        for (const member of stage.administrations)
          expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      }
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(text).toContain("hold for approximately 7 days");
      for (const row of projectCanonicalCourse(course).fhir) {
        expect(row.asNeededBoolean).not.toBe(true);
        expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
      }
    }
  });

  it("retains a strict course bound without an exact course or invented indication", () => {
    const parsed = parseSig("Take 1 tablet BID for more than 7 days");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      for (const row of projectCanonicalCourse(course).fhir) {
        expect(row.asNeededBoolean).not.toBe(true);
        const bound = row.timing?.repeat?.boundsDuration;
        if (bound) expect(getQuantityComparator(bound)).toBe(">");
      }
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(text).toMatch(/more than 7 days|>7 days/u);
    }
  });
});
