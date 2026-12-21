import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["ทาครีม 1 กรัม วันละ 2 ครั้ง; ทาขี้ผึ้งอีกตัวเบาๆ บริเวณที่มีอาการ", false, "ขี้ผึ้งอีกตัว"],
  ["Apply another cream gently to the arm; Apply 1 g gel BID", true, "another cream"]
] as const)("keeps the measured schedule on its original product in %s", (text, otherFirst, product) => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const { administrations: rows } = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages[0];
    expect(rows).toHaveLength(2);
    const measured = rows[otherFirst ? 1 : 0], independent = rows[otherFirst ? 0 : 1];
    expect(measured.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    expect(measured.schedule?.recurrence?.frequency).toBe(2);
    expect(independent.amounts ?? []).toHaveLength(0);
    expect(independent.schedule?.recurrence?.frequency).toBeUndefined();
    const args = independent.syntax?.instructionGraph?.actions[0].args;
    expect(args?.map(a => a.role)).toEqual(["material", "manner", "site"]);
    expect(args?.[0].text).toBe(product);
  }
});

it("does not turn a prohibited product into a second positive administration", () => {
  const parsed = parseSig("Apply 1 g cream BID; do not apply another cream gently to the arm");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const { administrations: rows } = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages[0];
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    expect(rows[0].syntax?.instructionGraph?.actions.some(a => a.polarity === "negate" &&
      a.args.some(arg => arg.text === "another cream"))).toBe(true);
  }
});

it("keeps each independently named product when two treatment sentences use different units", () => {
  const parsed = parseSig("Apply 1 g cream BID; Apply another cream gently to the arm. " +
    "Apply 2 mL gel once daily; Apply another ointment gently to the leg.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const facts: unknown[] = [];
    for (const stage of stages) for (const row of stage.administrations)
      facts.push([row.amounts?.[0].quantity?.value, row.amounts?.[0].quantity?.unit,
        row.schedule?.recurrence?.frequency, row.syntax?.instructionGraph?.actions[0].args.find(a => a.role === "site")?.text]);
    expect(facts).toEqual([[1, "g", 2, undefined], [undefined, undefined, undefined, "the arm"],
      [2, "mL", 1, undefined], [undefined, undefined, undefined, "the leg"]]);
  }
});
