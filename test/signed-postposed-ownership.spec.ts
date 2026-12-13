import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it("keeps a local hold on the timed dose and the following preparation with its oral amount", () => {
  const parsed = parseSig("Take 1 tablet at 08:00, hold if dizzy; Dissolve 1 tablet in 100 mL water then take 5 mL");
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const rows = course.stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(rows[0].syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["hold"]);
    expect(rows[1].amounts).toMatchObject([{ quantity: { value: 5, unit: "mL" } }]);
    expect(rows[1].syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["dissolve"]);
    expect(rows[1].method?.text).toBe("Take");
  }
});
