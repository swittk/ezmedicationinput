import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2,
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };

function views(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)];
}

it.each([
  ["Wash hands before shake bottle and wash face after shake bottle then take 1 tablet daily",
    "hands", "face", "shake bottle"],
  ["ล้างมือก่อนเขย่าขวด และล้างหน้าหลังเขย่าขวด แล้วรับประทาน 1 เม็ด วันละครั้ง",
    "มือ", "หน้า", "เขย่าขวด"]
])("keeps each washing site and activity off the oral tablet in %s", (source, first, second, activity) => {
  for (const input of views(source)) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.target).toBeUndefined();
    expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "26643006" }));
    expect(row.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    const graph = row.syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["wash", "wash"]);
    expect(graph.actions.map(a => a.args.map(b => b.text))).toEqual([[first, activity], [second, activity]]);
    expect(graph.actions.map(a => a.args[1].relation)).toEqual(["before", "after"]);
    expect(graph.relations?.some(r => r.kind === "then" && r.administrationTarget)).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
  }
});

it.each([
  ["Clean the wound after rinse with saline and clean the skin before rinse with water then do not take 3 tablets every 6 hours.",
    "the wound", "rinse with saline", "the skin", "rinse with water", "after", "before", "3 tablets", "every 6 hours"],
  ["ทำความสะอาดผิวก่อนล้างด้วยน้ำอุ่น และทำความสะอาดแผล หลังล้างด้วยน้ำสะอาด แล้วห้ามรับประทาน 2 เม็ด วันละ 2 ครั้ง",
    "ผิว", "ล้างด้วยน้ำอุ่น", "แผล", "ล้างด้วยน้ำสะอาด", "before", "after", "2 เม็ด", "วันละ 2 ครั้ง"]
])("keeps both rinses and the full prohibition without scheduling it in %s",
  (source, first, rinse, second, other, firstRelation, secondRelation, amount, cadence) => {
    for (const input of views(source)) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.length ?? 0).toBe(0);
      expect(rows[0].schedule?.recurrence).toBeUndefined();
      const graph = rows[0].syntax!.instructionGraph!;
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["clean", "clean", "take"]);
      expect(graph.actions.map(a => a.args.map(b => b.text))).toEqual([[first, rinse], [second, other], [amount, cadence]]);
      expect(graph.actions.slice(0, 2).map(a => a.args[1].relation)).toEqual([firstRelation, secondRelation]);
      expect(graph.actions[2].polarity).toBe("negate");
      expect(graph.relations).toMatchObject([{ kind: "then", fromActionIndex: 1, toActionIndex: 2 }]);
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  });
