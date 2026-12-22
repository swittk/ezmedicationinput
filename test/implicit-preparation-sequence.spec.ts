import { expect, it } from "vitest";
import {
  AdvicePolarity, importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages
} from "../src";

it.each(["apply to the wound as needed", "wash the face or hands after use"])(
  "keeps the local arguments of %s after an implicit preparation sequence", terminal => {
    const source = "Pour product 1-2 mL into the palm; mix with a small amount of water; " +
      "rub to form foam; clean external intimate area; rinse with clean water after use and " +
      terminal + "; use in the morning in the evening. Do not douche the vagina";
    const parsed = parseSig(source, { locale: "en" });
    expect(parsed.warnings).toEqual([]);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(1);
      const graph = members[0].syntax!.instructionGraph!;
      const applying = terminal.startsWith("apply");
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual([
        "pour", "mix", "rub", "clean", "rinse", applying ? "apply" : "wash", "douche"
      ]);
      expect(graph.primaryOwnership?.dose).toMatchObject({ actionIndex: 0, preparation: "amount" });
      expect(graph.actions[0].args).toContainEqual(expect.objectContaining({ role: "destination", text: "the palm" }));
      expect(graph.actions[4].args).toContainEqual(expect.objectContaining({ role: "activity", relation: "after" }));
      expect(graph.actions[6].polarity).toBe(AdvicePolarity.Negate);
      const target = graph.actions[5].args[0];
      expect(target).toMatchObject({ role: "site", text: applying ? "the wound" : "the face or hands" });
      expect(source.slice(target.span!.start, target.span!.end)).toBe(target.text);
      const [row] = projectCanonicalCourse(course).fhir;
      expect(row.doseAndRate?.[0].doseRange).toMatchObject({ low: { value: 1 }, high: { value: 2 } });
      expect(row.timing?.repeat?.when).toEqual(["MORN", "EVE"]);
      if (applying) {
        expect(graph.primaryOwnership?.administrationActionIndex).toBe(5);
        expect(row.site?.text).toBe("wound");
        expect(row.asNeeded).toBe(true);
      } else {
        expect(graph.actions[5].args[1]).toMatchObject({ role: "activity", relation: "after" });
        expect(row.site).toBeUndefined();
        expect(row.asNeeded).toBeFalsy();
      }
    }
  }
);

it.each(["", "Shake bottle before use; "])("keeps both local activities across an implicit link after %s", lead => {
  const source = lead + "Pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; rinse with clean water after use and " +
    "wash the hands and face after use; use in the morning in the evening. Do not douche the vagina";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.warnings).toEqual([]);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const course = importCanonicalCourse(input);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const graph = members[0].syntax!.instructionGraph!;
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual([
      ...(lead ? ["shake"] : []), "pour", "mix", "rub", "clean", "rinse", "wash", "douche"
    ]);
    const [rinse, wash, warning] = graph.actions.slice(-3);
    expect(rinse.args).toContainEqual(expect.objectContaining({ role: "activity", relation: "after" }));
    expect(wash.args).toMatchObject([
      { role: "site", text: "the hands and face" }, { role: "activity", relation: "after" }
    ]);
    expect(warning.polarity).toBe(AdvicePolarity.Negate);
    expect(graph.primaryOwnership?.dose).toMatchObject({ actionIndex: lead ? 1 : 0, preparation: "amount" });
    const [row] = projectCanonicalCourse(course).fhir;
    expect(row.site).toBeUndefined();
    expect(row.asNeeded).toBeFalsy();
    expect(row.doseAndRate?.[0].doseRange).toMatchObject({ low: { value: 1 }, high: { value: 2 } });
    expect(row.timing?.repeat?.when).toEqual(["MORN", "EVE"]);
  }
});
