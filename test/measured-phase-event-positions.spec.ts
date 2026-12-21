import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function phases(source: string) {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]
    .map(value => {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(value)));
      expect(course.instruction).toBe(source);
      expect(course.stages.map(stage => stage.administrations.length)).toEqual([1, 1]);
      const rows = course.stages.map(stage => stage.administrations[0]);
      expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      return rows;
    });
}

it.each([
  ["1 tab bid, then 2 tab at bedtime", "HS"],
  ["1 tab bid then 2 tab hs", "HS"],
  ["Take 1 tablet twice daily for 3 days then 2 tablets at bedtime", "HS"],
  ["1 tab bid then 2 tab in the morning", "MORN"],
  ["1 เม็ด วันละ 2 ครั้ง จากนั้น 2 เม็ด ตอนเช้า", "MORN"],
  ["1 tab bid then 2 tab after breakfast", "PCM"],
  ["1 เม็ด วันละ 2 ครั้ง แล้ว 2 เม็ด หลังอาหารเช้า", "PCM"],
] as const)("keeps the named position of the new amount without the previous BID in %s", (source, event) => {
  for (const [first, second] of phases(source)) {
    expect(first.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(second.schedule?.recurrence?.anchors).toEqual([event]);
    expect(second.schedule?.recurrence?.frequency).toBeUndefined();
    expect(second.schedule?.recurrence?.period).toBeUndefined();
  }
});

it.each(["1 tab bid, shake well, then 2 tab at bedtime",
  "1 เม็ด วันละ 2 ครั้ง, เขย่าให้ทั่ว, แล้ว 2 เม็ด ก่อนนอน"])("retains the advice and frequency with the first dose in %s", source => {
  for (const [first, second] of phases(source)) {
    expect(first.syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "shake" } }]);
    expect(first.schedule?.recurrence?.frequency).toBe(2);
    expect(second.schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(second.schedule?.recurrence?.frequency).toBeUndefined();
  }
});

it("keeps laterality and the two authored drop amounts at the phase boundary", () => {
  for (const [first, second] of phases("1 drop OD qid then 2 drops OD at bedtime")) {
    for (const row of [first, second]) {
      expect(row.target?.text).toBe("right eye");
      expect(row.amounts?.[0].quantity?.unit).toBe("drop");
    }
    expect(first.schedule?.recurrence?.frequency).toBe(4);
    expect(second.schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(second.schedule?.recurrence?.frequency).toBeUndefined();
  }
});

it.each([
  ["1 tab tid then 2 tab in the morning and at bedtime", ["MORN", "HS"], undefined],
  ["1 tab bid then 2 tab in the morning and at bedtime", ["MORN", "HS"], 2],
  ["1 tab bid then 2 tab after meals", ["PC"], 2],
  ["1 เม็ด วันละ 2 ครั้ง แล้ว 2 เม็ด หลังอาหาร", ["PC"], 2],
  ["1 tab tid then 2 tab daily at bedtime", ["HS"], 1],
] as const)("respects the number of named positions, generic meals and authored counts in %s", (source, anchors, frequency) => {
  for (const [, second] of phases(source)) {
    expect(second.schedule?.recurrence?.anchors).toEqual(anchors);
    expect(second.schedule?.recurrence?.frequency).toBe(frequency);
  }
});
