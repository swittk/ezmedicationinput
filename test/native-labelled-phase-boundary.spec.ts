import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each(["; ", ". ", " "])("keeps numbered administration phases independent across %j", delimiter => {
  const src = Array.from({ length: 8 }, (_, i) => {
    const amount = i % 4 + 1;
    return "Day " + (i + 1) + " take " + amount + (amount === 1 ? " tablet daily" : " tablets daily");
  }).join(delimiter);
  const result = parseSig(src);
  expect(result.meta.leftoverText).toBeUndefined();
  for (const input of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))]) {
    const course = importCanonicalCourse(input);
    const doses = course.stages.flatMap(stage => stage.administrations);
    expect(doses.map(dose => dose.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 3, 4, 1, 2, 3, 4]);
    expect(doses.map(dose => dose.schedule?.recurrence?.frequency)).toEqual(Array(8).fill(1));
  }
});
