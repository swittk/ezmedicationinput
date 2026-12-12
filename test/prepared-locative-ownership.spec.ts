import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it("keeps the transfer destination on its preparation and the selected Site on the application", () => {
  const parsed = parseSig("Shake well. Pour 2 mL into the palm. Rub into the scalp. Take 2 capsules.", { locale: "en" });
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(value))).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(2);
    const [application, oral] = rows;
    expect(application.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(application.syntax?.site?.text).toBe("scalp");
    const graph = application.syntax!.instructionGraph!;
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["shake", "pour", "rub"]);
    expect(graph.primaryOwnership).toMatchObject({
      dose: { actionIndex: 1, preparation: "amount" }, administrationActionIndex: 2
    });
    expect(graph.actions[1].args).toContainEqual(expect.objectContaining({ role: "destination", text: "the palm" }));
    expect(graph.actions[2].args).toContainEqual(expect.objectContaining({ role: "site", text: "the scalp" }));
    expect(oral.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "cap" });
    expect(oral.syntax?.site).toBeUndefined();
    expect(oral.syntax?.instructionGraph?.actions.some(action => action.predicate.lemma === "rub")).toBeFalsy();
  }
});
