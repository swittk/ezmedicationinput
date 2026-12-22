import { expect, it } from "vitest";
import { AdvicePolarity, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function rowsFor(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)].map(view =>
    importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(stage => stage.administrations));
}

it.each([
  ["Rinse the face.", "782155003", "89545001"],
  ["Rinse hands", "782155003", "85562004"]
])("preserves the direct cleansing method and target without adding a dose in %s", (source, method, target) => {
  for (const rows of rowsFor(source)) {
    expect(rows).toHaveLength(1);
    expect(rows[0].method?.coding?.[0].code).toBe(method);
    expect(rows[0].target?.coding?.[0].code).toBe(target);
    expect(rows[0].amounts?.length ?? 0).toBe(0);
    expect(rows[0].schedule?.recurrence).toBeUndefined();
  }
});

it.each(["Wash hands", "ล้างมือ"])("keeps the hand on the instruction alone in %s", source => {
  for (const rows of rowsFor(source)) {
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.target).toBeUndefined();
    expect(row.route).toBeUndefined();
    expect(row.amounts?.length ?? 0).toBe(0);
    expect(row.schedule?.recurrence).toBeUndefined();
    expect(row.syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "wash" }, args: [{ role: "site", coding: { code: "85562004" } }] }
    ]);
  }
});

it("retains the selected Thai cleansing method with its separately authored position", () => {
  for (const rows of rowsFor("ล้างมือทุกเช้า")) {
    expect(rows).toHaveLength(1);
    expect(rows[0].method?.coding?.[0].code).toBe("785900008");
    expect(rows[0].target?.coding?.[0].code).toBe("85562004");
    expect(rows[0].amounts?.length ?? 0).toBe(0);
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["MORN"]);
  }
});

it.each([
  ["Do not rinse the face", "rinse"],
  ["ห้ามล้างมือ", "wash"]
])("does not promote a prohibited procedure to an administration in %s", (source, verb) => {
  for (const rows of rowsFor(source)) {
    expect(rows).toHaveLength(1);
    expect(rows[0].method).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: verb }, polarity: AdvicePolarity.Negate }
    ]);
  }
});

it("keeps an ordered position list on the original cleansing method", () => {
  for (const rows of rowsFor("Rinse the wound every morning and noon and evening")) {
    expect(rows).toHaveLength(1);
    expect(rows[0].method?.text).toBe("Rinse");
    expect(rows[0].target?.text).toBe("wound");
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["MORN", "NOON", "EVE"]);
    expect(rows[0].choice).toBeUndefined();
  }
});

it("preserves the same wound and method in each alternative", () => {
  for (const rows of rowsFor("Rinse the wound every morning or evening")) {
    expect(rows.map(row => [row.method?.text, row.target?.text, row.schedule?.recurrence?.anchors])).toEqual([
      ["Rinse", "wound", ["MORN"]], ["Rinse", "wound", ["EVE"]]
    ]);
    expect(rows[0].choice?.groupId).toBeTruthy();
    expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
  }
});
