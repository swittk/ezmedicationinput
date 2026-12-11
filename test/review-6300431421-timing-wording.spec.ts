import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse, nextDueDoses,
  withPrimitiveTranslation, type FhirDosage, type FhirR6DosageInstruction, type MultilingualDosageInput
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL6294756902 selected directions and translation coverage", () => {
  const gts = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const th = { ...en, locale: "th" };
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 };
  const label = (english: string, thai?: string) => {
    const source = withPrimitiveTranslation(undefined, "en", english);
    return thai ? withPrimitiveTranslation(source, "th", thai) : source;
  };
  function check(wire: FhirDosage | FhirR6DosageInstruction, inspect: (input: MultilingualDosageInput) => void) {
    const saved = structuredClone(wire), native = importCanonicalCourse(wire), prior = structuredClone(native);
    inspect(wire);
    inspect(native);
    expect(wire).toStrictEqual(saved);
    expect(native).toStrictEqual(prior);
  }

  it("FULL6300431421 I03 keeps waking hours beside a six-hour cadence", () => {
    const wording = "Every six hours while awake";
    const repeat = { frequency: 1, period: 6, periodUnit: FhirPeriodUnit.Hour };
    for (const qualified of [false, true]) {
      const coding = { system: gts, code: "Q6H", display: "Q6H",
        ...(qualified ? { _display: label(wording) } : {}) };
      const row = { ...dose, timing: { code: { coding: [coding] }, repeat } };
      for (const wire of [fresh<FhirDosage>(row), fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })]) {
        check(wire, input => {
          expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence).toMatchObject(repeat);
          for (const style of ["short", "long"] as const) {
            const text = formatSig(input, style, en);
            expect(text.split(wording)).toHaveLength(qualified ? 2 : 1);
            expect(text).toMatch(/\b(?:q6h|every 6 hours)\b/iu);
          }
          expect(hasUntranslatedText(input, "th")).toBe(qualified);
          const start = "2027-01-01T07:00:00Z";
          expect(nextDueDoses(input, { ...query, orderedAt: start, from: start, limit: 3 }))
            .toEqual(["07", "13", "19"].map(hour => "2027-01-01T" + hour + ":00:00+00:00"));
        });
      }
    }
  });

  it("FULL6300431421 I04 preserves the supervised-dose note beside a previous-phase offset", () => {
    const note = "Two hours after the final supervised dose of phase 1";
    const contextCode = { coding: [{ system: "urn:ezmedicationinput:CodeSystem:course-phase-event",
      code: "previous-phase-end" }] };
    for (const qualified of [false, true]) {
      const wire: FhirR6DosageInstruction = fresh({ step: [
        { component: [{ ...dose, timing: { repeat: { count: 1 } } }] },
        { start: { contextCode, offsetDuration: { value: 2, unit: "h", code: "h" },
          ...(qualified ? { _text: label(note + ".") } : {}) },
          component: [{ ...dose, timing: { repeat: { count: 1 } } }] }
      ] });
      check(wire, input => {
        expect(importCanonicalCourse(input).stages[1].start).toMatchObject({
          anchor: "previous-phase-end", displacement: { value: 2, unit: "h" }
        });
        for (const style of ["short", "long"] as const) {
          const text = formatSig(input, style, en);
          expect(text.split("2 hours after the end of the previous phase")).toHaveLength(2);
          expect(text.split(note)).toHaveLength(qualified ? 2 : 1);
        }
      });
    }
  });

  it("keeps stock interval wording single and carries a requested waking qualification", () => {
    const repeat = { frequency: 1, period: 6, periodUnit: FhirPeriodUnit.Hour };
    for (const qualified of [false, true]) {
      const thai = "ทุก 6 ชั่วโมงขณะตื่น";
      const coding = { system: gts, code: "Q6H", display: "Q6H",
        _display: qualified ? label("Every six hours while awake", thai) : label("Every 6 hours") };
      const wire = fresh<FhirDosage>({ ...dose, timing: { code: { coding: [coding] }, repeat } });
      check(wire, input => {
        const english = formatSig(input, "long", en).toLowerCase();
        expect(english.split("every 6 hours")).toHaveLength(qualified ? 1 : 2);
        expect(english.split("q6h")).toHaveLength(qualified ? 2 : 1);
        expect(english.split("every six hours while awake")).toHaveLength(qualified ? 2 : 1);
        expect(english.split("while awake")).toHaveLength(qualified ? 2 : 1);
        expect(hasUntranslatedText(input, "th")).toBe(false);
        for (const style of ["short", "long"] as const) {
          const text = formatSig(input, style, th);
          expect(text.split("ทุก 6 ชั่วโมง")).toHaveLength(2);
          expect(text.split(thai)).toHaveLength(qualified ? 2 : 1);
        }
      });
    }
  });

  it("retains a separate closing note on the previous-phase offset", () => {
    const note = "Close two hours after the last supervised dose";
    const contextCode = { coding: [{ system: "urn:ezmedicationinput:CodeSystem:course-phase-event",
      code: "previous-phase-end" }] };
    const wire: FhirR6DosageInstruction = fresh({ step: [
      { component: [{ ...dose, timing: { repeat: { count: 1 } } }] },
      { end: { contextCode, offsetDuration: { value: 2, unit: "h", code: "h" }, _text: label(note + ".") },
        component: [{ ...dose, timing: { repeat: { count: 1 } } }] }
    ] });
    check(wire, input => {
      const stage = importCanonicalCourse(input).stages[1];
      expect(stage.end).toMatchObject({ anchor: "previous-phase-end", displacement: { value: 2, unit: "h" } });
      for (const style of ["short", "long"] as const) {
        const text = formatSig(input, style, en);
        expect(text.split("2 hours after the end of the previous phase")).toHaveLength(2);
        expect(text.split(note)).toHaveLength(2);
      }
    });
  });
});
