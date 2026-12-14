import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["1 tab po ac breakfast lunch dinner + 2 tab po pc breakfast lunch dinner", ["ACM", "ACD", "ACV"], ["PCM", "PCD", "PCV"]],
  ["1 tab po pc breakfast lunch dinner + 2 tab po ac breakfast lunch dinner", ["PCM", "PCD", "PCV"], ["ACM", "ACD", "ACV"]],
  ["1 tab po ac breakfast lunch + 2 tab po pc lunch dinner", ["ACM", "ACD"], ["PCD", "PCV"]],
  ["1 tab po pc breakfast + 2 tab po ac lunch pc dinner", ["PCM"], ["ACD", "PCV"]],
  ["1 tab po ac breakfast + 2 tab po pc lunch dinner hs", ["ACM"], ["PCD", "PCV", "HS"]]
] as const)("retains each adjacent meal list under its own directional head in %s", (source, first, second) => {
  const p = parseSig(source);
  for (const input of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)]) {
    const stages = importCanonicalCourse(input).stages;
    const members = stages[0].administrations.concat(...stages.slice(1).map(stage => stage.administrations));
    expect(members.map(m => m.schedule?.recurrence?.anchors)).toEqual([first, second]);
    expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
  }
});
