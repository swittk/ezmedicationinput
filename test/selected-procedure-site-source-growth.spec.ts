import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([3, 4, 5, 6])("keeps all %d ordered Sites and the distinct measured recipient", count => {
  const phrases = ["Wash left elbow", "clean skin", "wash hands", "clean skin", "wash hands", "clean skin"];
  const sites = ["left elbow", "skin", "hands", "skin", "hands", "skin"].slice(0, count);
  const input = phrases.slice(0, count).concat("apply 1 g to the right knee daily").join(" then ");
  const result = parseSig(input, { locale: "en" });
  expect(result.meta.leftoverText).toBeFalsy();
  for (const form of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)), JSON.parse(JSON.stringify(result.fhirNext))]) {
    const members = importCanonicalCourse(form).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].target?.text).toBe("right knee");
    expect(members[0].amounts?.[0]?.quantity?.value).toBe(1);
    const actions = members[0].syntax!.instructionGraph!.actions;
    expect(actions.map(action => action.args[0].text)).toEqual(sites);
    for (let i = 0; i < actions.length; i++) {
      const span = actions[i].args[0].span!;
      expect(input.slice(span.start, span.end)).toBe(sites[i]);
    }
  }
});
