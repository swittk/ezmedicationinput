import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const finding = { system: "urn:clinic", code: "SS" };
const inside = "stiff then take 1 tablet then sore";
const options = { prnReasonMap: {
  "stiff then sore": { text: "stiff then sore", coding: finding }, [inside]: { text: inside, coding: finding }
} };
const fresh = <T>(x: T): T => JSON.parse(JSON.stringify(x));

it.each([
  ["if SBP below 90", { kind: "measurement", name: "sbp", operation: "lt", value: 90 }],
  ["only if dizzy", { kind: "state", finding: { code: "404640003" } }],
  ["unless dizzy", { kind: "not", condition: { kind: "state", finding: { code: "404640003" } } }],
  ["unless dizzy then tired", { kind: "not", condition: { kind: "state", name: "dizzy then tired" } }],
  [`unless ${inside}`, { kind: "not", condition: { kind: "state", name: inside, finding } }],
  ["unless stiff then sore", { kind: "not", condition: { kind: "state", finding } }]
] as const)("keeps the entire predicate %j on its own measured dose", (predicate, condition) => {
  const p = parseSig(`Take 1 tablet ${predicate} then at 09:00 inject 2 mL.`, options);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, fresh(toFhirR5Dosages(p.fhir, p.course)), fresh(p.fhirNext)]) {
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(rows[0].predicate).toMatchObject(condition);
    expect(rows[0].schedule?.recurrence?.clocks).toBeUndefined();
    expect(rows[1].predicate).toBeUndefined();
    expect(rows[1].asNeeded).toBeFalsy();
    expect(rows[1].schedule?.recurrence?.clocks).toEqual(["09:00:00"]);
  }
});
