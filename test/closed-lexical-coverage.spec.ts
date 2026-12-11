import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src/index";

describe("closed lexical source coverage", () => {
  it.each(["and", "or"])("keeps four authored prohibitions linked by %s", connector => {
    const source = "Do not " + ["rub the eye", "touch the applicator",
      "rinse with water", "wash the face"].join(" " + connector + " ") + ".";
    const output = parseSig(source, { locale: "en" });
    const clause = output.meta.canonical.clauses[0];
    const native = clause.instructionGraph;
    expect(native?.actions.map(action => [action.predicate.lemma, action.polarity])).toEqual([
      ["rub", "negate"], ["touch", "negate"], ["rinse", "negate"], ["wash", "negate"]
    ]);
    expect(native?.actions[3].args).toContainEqual(expect.objectContaining({ role: "site", conceptId: "face" }));
    expect(native?.coverage?.complete).toBe(true);
    for (const wire of [output.fhir, output.fhirNext]) {
      expect(importCanonicalCourse(structuredClone(wire)).instruction).toBe(source);
    }
  });

  it("does not turn an unknown complement into a coded site", () => {
    const output = parseSig("Wash the blorf.", { locale: "en" });
    expect(output.longText).toContain("blorf");
    expect(output.meta.canonical.clauses[0].site?.coding).toBeUndefined();
  });
});
