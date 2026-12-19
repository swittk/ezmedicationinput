import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it("preserves a preparation's owned Site when the same Action also has a site-less reading", () => {
  const result = parseSig("Clean acne lesion then apply 1 g daily");
  for (const input of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
    const member = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages[0].administrations[0];
    const actions = member.syntax?.instructionGraph?.actions;
    const prep = actions?.find(action => action.predicate.lemma === "clean");
    expect(prep?.args).toMatchObject([{ role: "site", text: "acne lesion" }]);
    expect(member.target?.text).toBe("acne lesion");
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  }
});
