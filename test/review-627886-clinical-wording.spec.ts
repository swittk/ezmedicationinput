import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, toFhirR5Dosages } from "../src";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
import * as review627886 from "../src";
import { setDosageAlternativeChoice as choice627886 } from "../src/dosage-course";

describe("FULL6278860982 clinical comparison, admission and wording", () => {
  const day = review627886.FhirPeriodUnit.Day;
  const daily = () => ({ frequency: 1, period: 1, periodUnit: day });
  const english = { locale: "en", realizationMode: "normalized" } as const;
  const thai = { locale: "th", realizationMode: "normalized" } as const;
  const translation = (locale: string, text: string) => review627886.withPrimitiveTranslation(undefined, locale, text);
  const tablet = (clock = "08:00:00"): review627886.FhirDosage => ({
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { ...daily(), timeOfDay: [clock] } }
  });

  it("I09 lists only appointment branches available under each plan", () => {
    function appointment(plan: string, slot: string, clock: string) {
      const row = tablet(clock);
      row.timing!.repeat!.count = 1;
      choice627886(row, { groupId: "plan", branchId: plan, nested: { groupId: "slot", branchId: slot } });
      return row;
    }
    const source: review627886.FhirR6DosageInstruction = { step: [
      { component: [appointment("A", "early", "08:00:00"), appointment("B", "standard", "12:00:00")] },
      { component: [appointment("A", "standard", "12:00:00"), appointment("B", "late", "16:00:00")] }
    ] };
    const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 10 };
    for (const input of [importCanonicalCourse(source), fresh(toFhirR5Dosages(source)), fresh(source)]) {
      const before = structuredClone(input);
      const en = formatSig(input, "long", english), th = formatSig(input, "long", thai);
      expect(en.split("Choose one: (1) or (2).")).toHaveLength(2);
      expect(en).toContain("Choose one: (3) or (4) only if (1).");
      expect(en).toContain("Choose one: (4) or (5) only if (2).");
      expect(en).not.toContain("(3) or (4) or (5)");
      expect(th).toContain("เลือกอย่างใดอย่างหนึ่ง: (3) หรือ (4) เฉพาะเมื่อ (1).");
      expect(th).toContain("เลือกอย่างใดอย่างหนึ่ง: (4) หรือ (5) เฉพาะเมื่อ (2).");
      for (const [plan, slot, hour] of [
        ["A", "early", "08"], ["A", "standard", "12"], ["B", "standard", "12"], ["B", "late", "16"]
      ]) {
        const due = review627886.nextDueDosesDetailed(input, { ...options, alternativeChoices: { plan, slot } });
        expect(due.map(dose => [dose.time, dose.administration.amounts?.[0].quantity?.value]))
          .toEqual([["2027-01-01T" + hour + ":00:00+00:00", 1]]);
      }
      for (const [plan, slot] of [["A", "late"], ["B", "early"]])
        expect(() => nextDueDoses(input, { ...options, alternativeChoices: { plan, slot } }))
          .toThrowError(expect.objectContaining({ code: "unknown-alternative-branch" }));
      expect(() => nextDueDoses(input, { ...options, alternativeChoices: { plan: "A" } }))
        .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      expect(input).toStrictEqual(before);
    }
  });

  it("I10 keeps a full boundary translation separate from its signed event offset", () => {
    const event = { coding: [{ system: "urn:clinic:events", code: "dialysis-slot" }] };
    const hours = (value: number) => ({ value, unit: "h", code: "h", system: "http://unitsofmeasure.org" });
    const after = "Two hours after the second dialysis session.";
    const before = "Two hours before the second dialysis session.";
    const range = "Between two and four hours after the second dialysis session.";
    const context = "the second dialysis session";
    for (const [end, selected, point] of [
      [{ contextCode: event, _text: translation("en", after), offsetDuration: hours(2) }, after, "2 hours after the event"],
      [{ contextCode: event, _text: translation("en", before), offsetDuration: hours(-2) }, before, "2 hours before the event"],
      [{ contextCode: event, _text: translation("en", range), offsetRange: { low: hours(2), high: hours(4) } },
        range, "2 hours – 4 hours after the event"],
      [{ contextCode: { ...event, _text: translation("en", context) }, offsetDuration: hours(2) },
        context, "2 hours after the second dialysis session"]
    ] as const) {
      const wire: review627886.FhirR6DosageInstruction = fresh({ step: [{ end, component: [tablet()] }] });
      const saved = structuredClone(wire), native = importCanonicalCourse(wire);
      expect(native.stages[0].end?.anchor).toBe("coded-event");
      for (const input of [wire, native]) for (const style of ["long", "short"] as const) {
        const text = formatSig(input, style, english);
        expect(text).toContain("Timing requires review");
        expect(text.split(selected)).toHaveLength(2);
        expect(text.split(point)).toHaveLength(2);
        expect(text).not.toContain("dialysis-slot");
        expect(text).not.toContain("after Two hours after");
        expect(text).not.toContain("before Two hours before");
      }
      expect(review627886.projectCanonicalCourse(native).fhirNext.step![0].end).toStrictEqual(wire.step![0].end);
      expect(wire).toStrictEqual(saved);
    }
  });

  it("B05 audits translation-only R6 directions even without administrations", () => {
    const original = "Use the blue bottle", translated = "ใช้ขวดสีฟ้า";
    const en = translation("en", original);
    const both = review627886.withPrimitiveTranslation(en, "th", translated);
    for (const [wire, expectedGap] of [
      [{ _renderedInstruction: en }, true], [{ _renderedInstruction: both }, false],
      [{ renderedInstruction: original, _renderedInstruction: translation("th", translated) }, false]
    ] as const) {
      for (const input of [fresh(wire), importCanonicalCourse(fresh(wire))]) {
        const saved = structuredClone(input);
        expect(importCanonicalCourse(input).stages).toEqual([]);
        expect(formatSig(input, "long", english)).toBe(original);
        expect(review627886.hasUntranslatedText(input, "th-TH")).toBe(expectedGap);
        if (expectedGap) expect(review627886.hasUntranslatedText(input, "en-GB")).toBe(false);
        else expect(formatSig(input, "long", thai)).toBe(translated);
        expect(input).toStrictEqual(saved);
      }
    }
    for (const companion of [{ id: "header" }, review627886.withPrimitiveLanguage(undefined, "en")])
      expect(review627886.hasUntranslatedText({ _renderedInstruction: companion }, "th")).toBe(false);
  });

  it("B06 flags a selected foreign-only route companion while exempting a bare code", () => {
    const local = { system: "urn:clinic:route", code: "cup" };
    const label = "By mouth with the clinic cup", th = "ทางปากด้วยถ้วยของคลินิก";
    const en = translation("en", label);
    for (const [coding, missing, hasEnglishLabel] of [
      [{ ...local, _display: en }, true, true],
      [{ ...local, _display: review627886.withPrimitiveTranslation(en, "th", th) }, false, true],
      [{ ...local, display: label }, true, false],
      [{ ...local, _display: { id: "route-label" } }, false, false],
      [local, false, false]
    ] as const) {
      const row = { route: { coding: [coding] }, doseAndRate: [{ doseQuantity: { value: 5, unit: "mL" } }] };
      const r5 = fresh(row), r6 = fresh({ step: [{ component: [row] }] });
      for (const input of [r5, r6, importCanonicalCourse(r5), importCanonicalCourse(r6)]) {
        const saved = structuredClone(input);
        expect(review627886.hasUntranslatedText(input, "th")).toBe(missing);
        if (hasEnglishLabel) {
          expect(formatSig(input, "long", english)).toContain(label);
          expect(review627886.hasUntranslatedText(input, "en")).toBe(false);
          if (!missing) expect(formatSig(input, "long", thai)).toContain(th);
        }
        expect(importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0].quantity)
          .toMatchObject({ value: 5, unit: "mL" });
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("B07 selects the oral syringe Coding label with the oral abbreviation and matching audit", () => {
    const display = "Oral administration with an oral syringe";
    const base = "ทางปากด้วยกระบอกป้อนยา", region = "ทางปากด้วยกระบอกป้อนยาของคลินิก";
    const primitive = "ทางปากด้วยกระบอกป้อนยาที่ให้มา", whole = "ให้ทางปากด้วยกระบอกป้อนยาสีฟ้า";
    const oral = { system: "http://snomed.info/sct", code: "26643006", display };
    const mapped = { ...oral, i18n: { th: base, "th-TH": region } };
    const local = { system: "urn:clinic:route", code: "syringe", display };
    const cases = [
      { route: { coding: [mapped] }, locale: "th", expected: base },
      { route: { coding: [local, mapped] }, locale: "th-TH", expected: region },
      { route: { coding: [mapped, local] }, locale: "th-TH", expected: region },
      { route: { coding: [{ ...mapped, _display: translation("th", primitive) }] }, locale: "th", expected: primitive },
      { route: { _text: translation("th", whole), coding: [mapped] }, locale: "th", expected: whole },
      { route: { coding: [oral] }, locale: "th", expected: display }
    ];
    for (const { route, locale, expected } of cases) {
      const native: review627886.CanonicalCourse = { kind: "course", stages: [{ administrations: [{
        kind: "administration", route, amounts: [{ quantity: { value: 5, unit: "mL" } }],
        schedule: { recurrence: { ...daily(), clocks: ["08:00:00"] } }
      }] }] };
      const saved = structuredClone(native);
      for (const style of ["short", "long"] as const) {
        const text = formatSig(native, style, { ...thai, locale });
        expect(text).toContain(expected);
        if (style === "short" && expected !== whole) expect(text).toContain("PO");
        if (expected !== display) expect(text).not.toContain(display);
        // The complete label includes the base phrase. A second copy would be a duplicate.
        if (expected !== display) expect(text.split(base)).toHaveLength(2);
      }
      expect(review627886.hasUntranslatedText(native, locale)).toBe(expected === display);
      expect(native).toStrictEqual(saved);
    }
  });
});
