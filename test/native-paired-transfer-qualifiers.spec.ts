import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it("binds the prepared Amount and retains the later Action's native occurrence and manner", () => {
  const parsed = parseSig("Shake well. Pour 2 mL into the palm. Rub into the scalp, then rinse the scalp once daily as needed.", { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const source of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(source)));
    const [row] = course.stages.flatMap(s => s.administrations);
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(row.schedule?.recurrence).toBeUndefined();
    expect(row.prn).toBeUndefined();
    const actions = row.syntax?.instructionGraph?.actions;
    expect(actions?.map(a => a.predicate.lemma)).toEqual(["shake", "pour", "rub", "rinse"]);
    expect(actions?.[2].args.map(a => a.role)).toEqual(["site"]);
    expect(actions?.[3].args).toContainEqual(expect.objectContaining({ role: "time", text: "once daily" }));
    expect(actions?.[3].args).toContainEqual(expect.objectContaining({ role: "manner", text: "as needed" }));
  }
});
