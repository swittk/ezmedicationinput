import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";

describe("independent authored scope products", () => {
  it.each([2, 4, 8])("retains every measured action and its own independent advice through %i pairs", count => {
    const walking = "Continue 10 minutes of walking";
    const ride = "Arrange a ride home";
    const source = ("Take 2 tablets daily. " + walking + ". Take 1 tablet daily. " + ride + ". ").repeat(count).trim();
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    const expected: number[] = [];
    for (let i = 0; i < count; i++) expected.push(2, 1);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const wire = JSON.parse(JSON.stringify(input));
      const actual = importCanonicalCourse(wire).stages.flatMap(stage =>
        stage.administrations.map(member => member.amounts?.[0]?.quantity.value));
      expect(actual).toEqual(expected);
      const rendered = formatSig(wire, "long", { locale: "en", realizationMode: "normalized" });
      expect(rendered.split(walking)).toHaveLength(count + 1);
      expect(rendered.split(ride)).toHaveLength(count + 1);
      for (const clause of rendered.split(";")) {
        expect(clause.includes(walking)).toBe(clause.includes("2 tablets"));
        expect(clause.includes(ride)).toBe(clause.includes("1 tablet"));
      }
    }
  });
});
