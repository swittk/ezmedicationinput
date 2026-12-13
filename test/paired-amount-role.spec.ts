import { describe, it, expect } from "vitest";
import { formatSig, importCanonicalCourse, hasUntranslatedText, toFhirR5Dosages, withPrimitiveTranslation } from "../src";
import type { FhirR6DosageInstruction } from "../src";

describe("Independent patient wording and one qualified dose-rate pair", () => {
  const name = "For the loading dose only";
  const thai = "เฉพาะขนาดยาเริ่มต้น";
  const patientInstruction = "Do not drink alcohol while using this medication.";
  const doseQuantity = { value: 100, unit: "mL" };
  const rateQuantity = { value: 25, unit: "mL/h" };
  const first = withPrimitiveTranslation(undefined, "en", name);
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  function views(order: FhirR6DosageInstruction) {
    const rows = fresh(toFhirR5Dosages(order));
    return [fresh(order), importCanonicalCourse(order), rows, rows[0]];
  }
  for (const [kind, type] of [
    ["scalar", { text: name }],
    ["translation", { _text: first }],
    ["localized", { _text: withPrimitiveTranslation(first, "th", thai) }]
  ] as const) it("limits the " + kind + " role to the one amount pair", () => {
    const order = { step: [{ component: [{ patientInstruction, doseAndRate: [{ type, doseQuantity, rateQuantity }] }] }] };
    for (const input of views(order)) {
      const before = fresh(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toMatchObject([{ role: type, quantity: doseQuantity, rate: rateQuantity }]);
      expect(member.patientInstruction).toBe(patientInstruction);
      for (const locale of ["en", "th"]) {
        const label = kind === "localized" && locale === "th" ? thai : name;
        for (const style of ["long", "short"] as const) {
          const view = formatSig(input, style, { locale });
          expect(view.split(label)).toHaveLength(2);
          const opening = view.indexOf(label + " (");
          expect(opening).toBeGreaterThanOrEqual(0);
          const end = view.indexOf(")", opening);
          expect(end).toBeGreaterThan(opening);
          expect(view.slice(opening, end)).toMatch(/100.*25 mL\/h/);
          if (style === "long") {
            expect(view.split(patientInstruction.slice(0, -1))).toHaveLength(2);
            expect(view.indexOf("Do not drink")).toBeGreaterThan(end);
          }
        }
      }
      expect(fresh(input)).toEqual(before);
    }
  });

  it("keeps a supplied warning beside an unlabelled pair", () => {
    for (const input of views({ step: [{ component: [{ patientInstruction,
      doseAndRate: [{ doseQuantity, rateQuantity }] }] }] })) {
      const text = formatSig(input, "long", { locale: "en" });
      expect(text).not.toContain(name);
      expect(text).toContain("100");
      expect(text).toContain("25 mL/h");
      expect(text).toContain("Do not drink");
    }
  });

  for (const paired of [false, true]) it("passes the selected warning to a formatter on " + (paired ? "a pair" : "one dose"), () => {
    const _patientInstruction = withPrimitiveTranslation(
      withPrimitiveTranslation(undefined, "fr", "Ne pas conduire"), "en-GB", "Avoid driving");
    const order = { step: [{ component: [{ _patientInstruction,
      doseAndRate: [paired ? { type: { _text: first }, doseQuantity, rateQuantity } : { doseQuantity }] }] }] };
    for (const input of views(order)) {
      const seen: string[] = [];
      const text = formatSig(input, "long", { locale: "en-GB", i18n: { locale: "en-GB", inherit: "en",
        formatLong: ({ clause, defaultText }) => {
          seen.push(defaultText);
          return clause.patientInstruction ?? "missing";
        }
      } });
      expect(seen).toHaveLength(1);
      expect(seen[0]).toContain("Avoid driving");
      expect(text).toContain("Avoid driving");
    }
  });

  it("keeps an independent patient scalar and translation together for the formatter", () => {
    const _patientInstruction = withPrimitiveTranslation(undefined, "th", "ห้ามขับรถ");
    for (const input of views({ step: [{ component: [{ patientInstruction: "Do not drive.", _patientInstruction,
      doseAndRate: [{ doseQuantity }] }] }] })) {
      const seen: string[] = [];
      const text = formatSig(input, "long", { locale: "th", i18n: { locale: "th", inherit: "th",
        formatLong: ({ clause, defaultText }) => {
          seen.push(defaultText);
          return clause.patientInstruction ?? "missing";
        }
      } });
      expect(seen).toHaveLength(1);
      expect(seen[0]).toContain("ห้ามขับรถ");
      expect(text).toContain("ห้ามขับรถ");
    }
  });

  it("keeps the dose range together with the ratio and original role", () => {
    const type = { _text: first };
    const doseRange = { low: { value: 100, unit: "mL" }, high: { value: 150, unit: "mL" } };
    const rateRatio = { numerator: { value: 25, unit: "mL" }, denominator: { value: 1, unit: "h" } };
    for (const input of views({ step: [{ component: [{ patientInstruction,
      doseAndRate: [{ type, doseRange, rateRatio }] }] }] })) {
      const text = formatSig(input, "long", { locale: "en" });
      expect(text.split(name)).toHaveLength(2);
      expect(text).toMatch(/For the loading dose only \([^)]*100[^)]*150[^)]*25 mL \/ 1 h\)/);
      expect(text.indexOf("Do not drink")).toBeGreaterThan(text.indexOf(")", text.indexOf(name)));
    }
  });

  it("audits a missing role translation even when the original label is retained", () => {
    for (const type of [{ _text: first }, { _text: withPrimitiveTranslation(first, "th", thai) }]) {
      for (const input of views({ step: [{ component: [{ doseAndRate: [{ type, doseQuantity, rateQuantity }] }] }] })) {
        expect(hasUntranslatedText(input, "en")).toBe(false);
        expect(hasUntranslatedText(input, "th")).toBe(type._text === first);
      }
    }
  });
});
