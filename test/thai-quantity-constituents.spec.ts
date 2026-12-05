import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse } from "../src/index";
import { lexInput } from "../src/lexer/lex";
import { resolveBodySiteLexeme } from "../src/body-site-grammar";
import type { ParseOptions } from "../src/types";

describe("Thai complete maximum lead", () => {
  it.each([
    { source: "รับประทาน 1 เม็ด ทุก 6 ชั่วโมง ห้ามเกิน 4 เม็ดต่อวัน", prn: false },
    { source: "รับประทาน 1 เม็ด ทุก 6 ชั่วโมง เมื่อปวด ห้ามเกิน 4 เม็ดต่อวัน", prn: true },
    { source: "รับประทาน 1 เม็ด ทุก 6 ชั่วโมง ห้ามเกินสี่เม็ดต่อวัน", prn: false }
  ])("keeps the selected amount ceiling and indication: $source", ({ source, prn }) => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].timing?.repeat).toMatchObject({ period: 6, periodUnit: "h" });
      expect(rows[0].maxDosePerPeriod).toMatchObject([{
        numerator: { value: 4, unit: "tab" }, denominator: { value: 1, unit: "d" }
      }]);
      expect(Boolean(rows[0].asNeeded)).toBe(prn);
      if (prn) expect(rows[0].asNeededFor).toMatchObject([{ coding: [{ code: "22253000" }] }]);
      else expect(rows[0].asNeededFor).toBeUndefined();
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2026-12-05T00:00:00Z", from: "2026-12-05T00:00:00Z",
        timeZone: "UTC", durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "tab", quantityKind: "maximum" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).not.toContain("Avoid");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("retains the complete authored lexical source span", () => {
    const source = "ห้ามเกิน 4 เม็ดต่อวัน";
    const lead = lexInput(source).find(token => token.canonical === "maximum");
    expect(lead).toMatchObject({ sourceStart: 0, sourceEnd: "ห้ามเกิน".length });
    expect(source.slice(lead!.sourceStart, lead!.sourceEnd)).toBe("ห้ามเกิน");
  });

  it("retains genuine avoidance without inventing a cap", () => {
    const source = "รับประทาน 1 เม็ด วันละ 2 ครั้ง ห้ามดื่มแอลกอฮอล์", parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows[0].maxDosePerPeriod).toBeUndefined();
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Avoid alcoholic drinks");
      expect(course.instruction).toBe(source);
    }
  });

  it("retains an unresolved ceiling without manufacturing a quantity", () => {
    const source = "รับประทาน 1 เม็ด วันละ 2 ครั้ง ห้ามเกินขนาดที่กำหนด", parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows[0].maxDosePerPeriod).toBeUndefined();
      expect(rows[0].timing?.repeat?.countMax).toBeUndefined();
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(course.instruction).toBe(source);
    }
  });
});


describe("Thai complete counted anatomical target", () => {
  const origin = "2027-01-01T08:00:00Z";
  const query = { from: origin, orderedAt: origin, timeZone: "UTC", limit: 10 };
  const expectedTimes = Array.from({ length: 8 }, (_, index) => Date.parse(origin) + index * 15 * 60_000);

  it.each(["ตา 2 ข้าง", "ตา2ข้าง", "ตา สอง ข้าง", "ตา ๒ ข้าง", "ตา๒ข้าง", "ตาสองข้าง", "ตาทั้งสองข้าง"])(
    "retains the registered bilateral nominal and per-eye amount: %s", head => {
      expect(resolveBodySiteLexeme(head)?.definition).toMatchObject({
        coding: { code: "40638003" }, administrationTargetCount: 2
      });
      const source = "หยอด" + head + " ข้างละ 1 หยด ทุก 15 นาที จำนวน 8 ครั้ง", parsed = parseSig(source);
      const siteSpan = parsed.meta.canonical.clauses[0].site!.range!;
      expect(source.slice(siteSpan.start, siteSpan.end)).toBe(head);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const saved = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations), rows = projectCanonicalCourse(course).fhir;
        expect(members).toHaveLength(1);
        expect(rows).toHaveLength(1);
        expect(members[0].targetCount).toBe(2);
        expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "drop" } }]);
        expect(rows[0].site?.coding).toMatchObject([{ code: "40638003" }]);
        expect(rows[0].route?.coding).toMatchObject([{ code: "54485002" }]);
        expect(rows[0].timing?.repeat).toMatchObject({ count: 8, period: 15, periodUnit: "min" });
        expect(nextDueDoses(input, query).map(Date.parse)).toEqual(expectedTimes);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 16, unit: "drop" });
        expect(calculateTotalUnits({ dosage: input, ...query, from: new Date(expectedTimes[1]).toISOString(),
          durationValue: 1, durationUnit: "d" })).toMatchObject({ totalUnits: 14, unit: "drop" });
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(saved);
      }
    });

  it.each([
    { head: "ตา", dose: 2, code: "81745001" },
    { head: "ตา", dose: 1, code: "81745001" },
    { head: "ตา 1 ข้าง ข้างละ", dose: 1, code: "81745001" },
    { head: "ตา1ข้าง ข้างละ", dose: 1, code: "81745001" },
    { head: "ตา ๑ ข้าง ข้างละ", dose: 1, code: "81745001" },
    { head: "ตาหนึ่งข้าง ข้างละ", dose: 1, code: "81745001" },
    { head: "ตาซ้าย", dose: 1, code: "1290031003" },
    { head: "ตาขวา", dose: 1, code: "1290032005" }
  ])("keeps the explicit amount and side separate: $head $dose", ({ head, dose, code }) => {
    const source = `หยอด${head} ${dose} หยด ทุก 15 นาที จำนวน 8 ครั้ง`, parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(course.stages[0].administrations[0].targetCount ?? 1).toBe(1);
      expect(rows[0].site?.coding).toMatchObject([{ code }]);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: dose, unit: "drop" });
      expect(nextDueDoses(input, query).map(Date.parse)).toEqual(expectedTimes);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: dose * 8, unit: "drop" });
      expect(course.instruction).toBe(source);
    }
  });

  it.each(["ตา 2 ข้าง", "ตา สอง ข้าง"])("preserves the selected caller site coding for %s", head => {
    const options: ParseOptions = { siteCodeMap: { [head]: {
      coding: { system: "urn:clinic:body-site", code: "paired-target", display: "Clinic paired target" },
      text: "clinic paired target", administrationTargetCount: 2
    } } };
    const before = JSON.stringify(options), source = "หยอด" + head + " ข้างละ 1 หยด ทุก 15 นาที จำนวน 8 ครั้ง";
    const parsed = parseSig(source, options);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows[0].site?.coding).toMatchObject([{ system: "urn:clinic:body-site", code: "paired-target" }]);
      expect(course.stages[0].administrations[0].targetCount).toBe(2);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 16, unit: "drop" });
      expect(course.instruction).toBe(source);
    }
    expect(JSON.stringify(options)).toBe(before);
  });

  it("does not derive bilateral anatomy from an unknown target and a number", () => {
    const source = "หยอด zovu 2 ข้าง ข้างละ 1 หยด ทุก 15 นาที จำนวน 8 ครั้ง", parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows.flatMap(row => row.site?.coding?.map(coding => coding.code) ?? [])).not.toContain("40638003");
      expect(course.stages.flatMap(stage => stage.administrations).some(member => member.targetCount === 2)).toBe(false);
      expect(course.instruction).toBe(source);
    }
  });
});
