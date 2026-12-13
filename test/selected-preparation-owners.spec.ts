import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it("binds each preparation to its own consumer, quantity and vehicle", () => {
  const parsed = parseSig("Mix one sachet with water and drink; Mix two sachets with juice and drink");
  expect(parsed.warnings).toHaveLength(0);
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const course = importCanonicalCourse(input);
    let index = 0;
    for (const stage of course.stages) for (const administration of stage.administrations) {
      expect(administration.method?.text).toBe("Drink");
      expect(administration.amounts).toMatchObject([{ quantity: { value: index + 1 } }]);
      const actions = administration.syntax!.instructionGraph!.actions;
      expect(actions.map(a => a.predicate.lemma)).toEqual(["mix", "drink"]);
      expect(actions[0].args.some(arg => arg.text === (index ? "juice" : "water"))).toBe(true);
      index++;
    }
    expect(index).toBe(2);
  }
});
