import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

for (const terminal of ["", "."]) {
  it("preserves an authored clinical guard over a signed continuous program " + (terminal || "(no terminal)"), () => {
    const source = "If itching, rinse the mouth with water, then apply 2 mL to the wound twice daily" + terminal;
    const parsed = parseSig(source, { locale: "en" });
    expect(parsed.longText).toBe(source);
    const clause = parsed.meta.canonical.clauses[0];
    expect([clause.dose?.value, clause.schedule?.frequency, clause.site?.text]).toEqual([2, 2, "wound"]);
    expect(clause.prn?.enabled).not.toBe(true);
    for (const input of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const row = importCanonicalCourse(input).stages[0].administrations[0];
      expect(row.amounts?.[0]?.quantity?.value).toBe(2);
      expect(row.predicate).toMatchObject({ kind: "state", expected: true, finding: { code: "418363000" } });
    }
  });
}

it("leaves the next signed phase outside the continuous guard after a hard boundary", () => {
  const parsed = parseSig("If itching, rinse the mouth with water, then apply 2 mL to the wound twice daily; then apply 3 mL to the wound twice daily.");
  const course = importCanonicalCourse(parsed.meta.canonical.course!);
  const rows = [];
  for (const stage of course.stages) for (const row of stage.administrations) rows.push(row);
  expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([2, 3]);
  expect(rows[0].predicate).toMatchObject({ kind: "state", expected: true });
  expect(rows[1].predicate).toBeUndefined();
});
