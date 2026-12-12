import { expect, it } from "vitest";
import {
  AdvicePolarity, importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages
} from "../src/index";

it.each(["the face or hands", "the hands and face"])(
  "retains the target choice %s on the procedure and the dose on the transfer", target => {
    const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
      "rub to form foam; clean external intimate area; then rinse with clean water after use and " +
      `wash ${target} after use; use in the morning in the evening. Do not douche the vagina`;
    const parsed = parseSig(source, { locale: "en" });
    expect(parsed.warnings).toEqual([]);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(1);
      const graph = members[0].syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual([
        "shake", "pour", "mix", "rub", "clean", "rinse", "wash", "douche"
      ]);
      expect(graph.primaryOwnership?.dose).toMatchObject({ actionIndex: 1, preparation: "amount" });
      const wash = graph.actions[6];
      expect(wash.args).toMatchObject([
        { role: "site", text: target }, { role: "activity", relation: "after", text: "use" }
      ]);
      expect(source.slice(wash.args[0].span!.start, wash.args[0].span!.end)).toBe(target);
      expect(graph.actions[7].polarity).toBe(AdvicePolarity.Negate);
      const [row] = projectCanonicalCourse(course).fhir;
      expect(row.site).toBeUndefined();
      expect(row.doseAndRate?.[0].doseRange).toMatchObject({ low: { value: 1 }, high: { value: 2 } });
      expect(row.timing?.repeat?.when).toEqual(["MORN", "EVE"]);
    }
  }
);
