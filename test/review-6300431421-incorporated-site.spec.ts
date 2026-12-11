import { describe, expect, it } from "vitest";
import * as release626347 from "../src/index";
import { formatSig, importCanonicalCourse, parseSig } from "../src/index";
import { AdviceArgumentRole } from "../src/types";

describe("FULL6294756902 procedure and course ownership", () => {
  function views(source: string) {
    const result = parseSig(source, { locale: "en" });
    const json = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    return [result.meta.canonical.course!, json(release626347.toFhirR5Dosages(result.fhir, result.course)), json(result.fhirNext!)];
  }

  it("FULL6300431421 B11 leaves an explicit singular eye singular", () => {
    for (const input of views("You should close the eye for 1 minute"))
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Should close the eye for 1 minute.");
  });

  it("B04 renders the manner of closing the eyes once alongside the duration", () => {
    for (const gentle of [true, false]) {
      for (const input of views("You should " + (gentle ? "gently " : "") + "close eyes for 1 minute")) {
        const before = structuredClone(input);
        const action = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
        expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Manner).map(arg => arg.text))
          .toEqual(gentle ? ["gently"] : []);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe(gentle ? "Should close the eyes gently for 1 minute." : "Should close the eyes for 1 minute.");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toBe(gentle ? "ควรหลับตาเบาๆ 1 นาที." : "ควรหลับตา 1 นาที.");
        expect(input).toStrictEqual(before);
      }
    }
  });
});
