import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

describe("ordered doses with local coordinated nonfinite advice", () => {
  it.each([2, 8])("keeps every measured clock and its own advice across %d phases", count => {
    const advice = "breaking, crushing, or chewing";
    const source: string[] = [];
    const amounts: number[] = [];
    for (let i = 1; i <= count; i++) {
      source.push(`Take ${i} ${i === 1 ? "tablet" : "tablets"} at 0${i}:00 without ${advice}`);
      amounts.push(i);
    }
    const parsed = parseSig(source.join("; then "));
    expect(parsed.meta.leftoverText).toBeFalsy();
    expect(parsed.meta.canonical.clauses.map(clause => clause.schedule?.timeOfDay))
      .toEqual(amounts.map(amount => [`0${amount}:00:00`]));
    for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhirNext), parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
      const administrations = course.stages.flatMap(stage => stage.administrations);
      expect(administrations.map(member => member.amounts?.[0]?.quantity?.value)).toEqual(amounts);
      for (const member of administrations) {
        const actual = member.syntax?.instructionGraph?.actions?.flatMap(action => action.args)
          .filter(argument => argument.relation === "without").map(argument => argument.text);
        expect(actual).toEqual([advice]);
      }
    }
  });
});
