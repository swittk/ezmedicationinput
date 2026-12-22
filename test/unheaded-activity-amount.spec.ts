import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const range = { range: { low: { value: 1, unit: "puff" }, high: { value: 2, unit: "puff" } } };
const puffs = { quantity: { value: 2, unit: "puff" } };
const gram = { quantity: { value: 1, unit: "g" } };
const from = "2027-01-04T00:00:00Z";

it.each([
  ["Before exercise, 2 puffs.", puffs, "before", "exercise"],
  ["ก่อนออกกำลังกาย 2 พัฟ", puffs, "before", "exercise"],
  ["Before exercise, 1-2 puffs.", range, "before", "exercise"],
  ["ก่อนออกกำลังกาย, 1-2 พัฟ.", range, "before", "exercise"],
  ["2 พัฟก่อนออกกำลังกาย", puffs, "before", "exercise"],
  ["1 g after bathing", gram, "after", "bathing"],
  ["หลังอาบน้ำ, 1 กรัม.", gram, "after", "showering"],
  ["After swimming, 2 drops", { quantity: { value: 2, unit: "drop" } }, "after", "swimming"]
] as const)("binds an explicit quantity to its local activity in %s", (source, amount, relation, text) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const data of [p.meta.canonical.course, p.fhir, p.fhirNext,
    toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
    const view = JSON.parse(JSON.stringify(data));
    const { stages, instruction } = importCanonicalCourse(view);
    expect(instruction).toBe(source);
    const rows = stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toMatchObject([amount]);
    expect(rows[0].schedule?.recurrence?.activityTiming).toMatchObject([{ relation, activity: { text } }]);
    expect(rows[0].schedule?.recurrence?.frequency).toBeUndefined();
    expect(nextDueDosesDetailed(view, { orderedAt: from, from, timeZone: "UTC", limit: 2 })).toEqual([]);
  }
});

it.each(["Before exercise", "ก่อนออกกำลังกาย"])("keeps an activity alone undosed in %s", source => {
  const rows = parseSig(source).meta.canonical.course!.stages.flatMap(stage => stage.administrations);
  expect(rows.every(a => !a.amounts?.length && !a.schedule)).toBe(true);
});

it.each(["Before exercise, do not take 2 tablets", "ก่อนออกกำลังกาย ห้ามรับประทาน 2 เม็ด"])(
  "keeps a prohibited amount inside its warning in %s", source => {
    const rows = parseSig(source).meta.canonical.course!.stages.flatMap(stage => stage.administrations);
    expect(rows.every(a => !a.amounts?.length)).toBe(true);
    expect(rows.flatMap(a => a.syntax?.instructionGraph?.actions ?? []).map(a => a.polarity)).toEqual(["negate"]);
  }
);
