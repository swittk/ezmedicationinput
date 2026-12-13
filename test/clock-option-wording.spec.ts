import { describe, expect, it } from "vitest";
import * as api from "../src";
import { formatSig, importCanonicalCourse, projectCanonicalCourse, toFhirR5Dosages, withPrimitiveTranslation } from "../src";

describe("Complete and incomplete clock wording on imported instructions", () => {
  type Windows = NonNullable<api.AdviceArgument["clockAlternatives"]>;
  const before: Windows[number] = { relation: api.AdviceRelation.Before, time: "09:00:00" };
  const after: Windows[number] = { relation: api.AdviceRelation.After, time: "07:00:00" };
  const choice = [{ ...before, time: "08:00:00" }, { ...after, time: "17:00:00" }];
  const preview = (input: Parameters<typeof formatSig>[0], locale: string) =>
    formatSig(input, "long", { locale, realizationMode: "normalized" });
  function procedure(text: string, clockAlternatives: Windows, missing = false) {
    const sourceText = "Reinsert the ring";
    const extension = api.buildInstructionGraphExtension({ sourceText, sourceLocale: "en", actions: [{
      force: api.AdviceForce.Sequence, predicate: { lemma: "reinsert", display: "Reinsert" },
      sourceText, span: { start: 0, end: sourceText.length },
      args: [{ role: api.AdviceArgumentRole.Object, text: "the ring" },
        { role: api.AdviceArgumentRole.Time, text, clockAlternatives, sourceExtensions: missing ? [
          { url: "afterClockOption", _valueTime: { extension: [
            { url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }
          ] } }
        ] : undefined }]
    }] })!;
    const r5 = [{ extension: [extension] }];
    const native = importCanonicalCourse(r5);
    const projected = projectCanonicalCourse(native);
    return [r5, native, structuredClone(projected.fhir), structuredClone(projected.fhirNext)] as const;
  }

  it("keeps terminal punctuation on the wire and the usual time inline", () => {
    const display = "the usual time.";
    const coding = [{ system: "urn:ezmedicationinput:CodeSystem:medication-instruction-concept",
      code: "usual-regimen-time", display }];
    const _text = withPrimitiveTranslation(withPrimitiveTranslation(undefined, "en", "at the usual time"), "th", "เวลาปกติ");
    const component = { timing: { repeat: { frequency: 1, period: 1, periodUnit: api.FhirPeriodUnit.Day } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tablet" } }],
      route: { coding: [{ system: "http://snomed.info/sct", code: "26643006" }] },
      additionalInstruction: [{ coding, _text }] };
    for (const input of [[component], { step: [{ component: [component] }] }]) {
      expect(preview(input, "en")).toBe("Take 1 tablet orally once daily at the usual time.");
      const th = preview(input, "th");
      expect(th.split("เวลาปกติ")).toHaveLength(2);
      expect(th).not.toContain("usual time");
      expect(toFhirR5Dosages(input)[0].additionalInstruction?.[0].coding?.[0].display).toBe(display);
    }
  });

  it.each<[string, Windows]>([
      ["before 09:00", [before]],
      ["after 07:00 and before 09:00", [{ ...after, and: [before] }]],
      ["before 08:00 or after 17:00.", choice],
      ["15 minutes before 08:00 or after 17:00.", [{ ...choice[0], quantity: { value: 15, unit: "min" } }, choice[1]]]
    ])("states each selected clock only once in %s", (label, options) => {
    for (const input of procedure(label, options)) {
      const text = preview(input, "en");
      expect(text).toContain(label);
      const th = preview(input, "th");
      for (const clock of label.match(/\d\d:\d\d/g)!) {
        expect(text.split(clock)).toHaveLength(2);
        expect(th.split(clock)).toHaveLength(2);
      }
      expect(th).toContain(" the ring ");
      expect(th).toContain("ก่อน");
      if (label.includes("after")) expect(th).toContain("หลัง");
    }
  });

  it("covers the compact and spaced Thai alternatives without duplicating their clocks", () => {
    for (const label of ["ก่อน08:00หรือหลัง17:00", "ก่อน08:00 หรือ หลัง17:00", "ก่อน 08:00 หรือ หลัง 17:00.",
      "ก่อน08:00น. หรือหลัง17:00น.", "ก่อน 08:00 น. หรือ หลัง 17:00 น."]) {
      for (const input of procedure(label, choice)) {
        const text = preview(input, "th");
        expect(text).toMatch(/ก่อน.*08:00.*หรือ.*หลัง.*17:00/);
        for (const clock of ["08:00", "17:00"]) expect(text.split(clock)).toHaveLength(2);
      }
    }
  });

  it("keeps distinct limits visible beside a partial or qualified clock label", () => {
    for (const label of ["in the morning", "before 08:00", "before 08:00 or after 17:00 on dialysis days."]) {
      for (const input of procedure(label, choice)) {
        const text = preview(input, "en");
        expect(text).toContain(label);
        expect(text).toMatch(/\(before 0?8:00.* or .*after 17:00/i);
      }
    }
  });

  it("shows a missing alternative beside the known clock without dropping its bound", () => {
    for (const label of ["", "before 09:00"]) for (const input of procedure(label, [before], true)) {
      const en = preview(input, "en");
      expect(en.match(/0?9:00/g)).toHaveLength(1);
      expect(en).toMatch(/before 0?9:00.* or .*timing requires review.*after unspecified/i);
      expect(preview(input, "th")).toMatch(/09:00.*หรือ.*ตรวจสอบ.*หลังไม่ระบุค่า/);
      const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      const time = api.parseInstructionGraphExtension(rows[0].extension)!.actions[0].args[1];
      expect(time.clockAlternatives).toMatchObject([before]);
      expect(time.sourceExtensions).toContainEqual(expect.objectContaining({ url: "afterClockOption",
        _valueTime: { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }] } }));
    }
  });
});
