import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";
import { parseClauseSign } from "../src/parser";

describe("selected application presentation", () => {
  it.each([
    ["a thick ribbon", "เป็นแถบหนาๆ"],
    ["a thin strip", "เป็นแถบบางๆ"],
    ["a thick line", "เป็นเส้นหนาๆ"],
    ["a thick film", "เป็นชั้นหนาๆ"]
  ])("keeps %s with the product and a complete target before the event", (shape, thai) => {
    const source = "Apply " + shape + " of ointment to left eye nightly";
    const frame = parseClauseSign(source).synsem.valence.instructionActions![0];
    expect(frame.args.map(arg => [arg.role, arg.text])).toEqual([
      ["material", "ointment"], ["manner", shape], ["site", "left eye"], ["time", "nightly"]
    ]);
    for (const arg of frame.args) expect(source.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
    const parsed = parseSig(source);
    expect(parsed.fhir[0].patientInstruction).toBe(shape);
    expect(parsed.fhirNext.step![0].component[0].patientInstruction).toBe(shape);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input);
      const administration = course.stages[0].administrations[0];
      expect(administration.amounts ?? []).toHaveLength(0);
      expect(administration.schedule?.recurrence?.anchors).toEqual(["NIGHT"]);
      expect(administration.target?.text).toBe("left eye");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Apply ointment in " + shape + " to the left eye at night.");
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("ทาขี้ผึ้ง" + thai);
      expect(th).toContain("ตาซ้าย");
      expect(th).not.toMatch(/[A-Za-z]/u);
    }
  });

  it.each([
    ["Do not spread cream thinly on the skin", "ครีมบางๆ"],
    ["Do not apply a thick layer of cream to the rash", "ครีมหนาๆ"]
  ])("retains the product under a prohibition in %s", (source, phrase) => {
    const parsed = parseSig(source);
    expect(parsed.fhir[0].additionalInstruction?.some(row =>
      row.coding?.some(coding => coding.code === "420162004" || coding.code === "246703001"))).not.toBe(true);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toMatch(/^ห้าม/u);
      expect(th).toContain(phrase);
    }
  });
});
