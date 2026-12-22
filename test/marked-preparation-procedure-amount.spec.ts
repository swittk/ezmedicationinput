import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["en", "Pour 3 mL into the palm, wash the hands before use and apply 1 g to the wound and apply 2 g to the scalp", "hands"],
  ["th", "เท 3 มิลลิลิตรลงฝ่ามือ; ล้างมือก่อนใช้ และทา 1 กรัมที่แผล และทา 2 กรัมที่หนังศีรษะ", "hand"],
  ["th", "เท 3 มิลลิลิตรลงฝ่ามือ. ล้างใบหน้าก่อนใช้ และทา 1 กรัมที่แผล และทา 2 กรัมที่หนังศีรษะ", "face"]
] as const)("keeps the preparation amount with the first measured procedure in %s %s", (locale, source, site) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    expect(course.stages).toHaveLength(1);
    const rows = course.stages[0].administrations;
    expect(rows.map(row => row.target?.text)).toEqual([site, "wound", "scalp"]);
    expect(rows.map(row => row.amounts?.[0]?.quantity)).toMatchObject([
      { value: 3, unit: "mL" }, { value: 1, unit: "g" }, { value: 2, unit: "g" }
    ]);
    const graph = rows[0].syntax!.instructionGraph!;
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["pour", "wash"]);
    expect(graph.primaryOwnership).toMatchObject({
      dose: { actionIndex: 0, preparation: "amount" }, administrationActionIndex: 1
    });
    expect(rows.map(row => row.schedule?.recurrence?.activityTiming?.map(t => t.relation)))
      .toEqual([["before"], undefined, undefined]);
  }
});

it.each([
  ["en", "Pour 3 mL into the palm; wash the face before use and apply to the wound after use and apply to the scalp before use"],
  ["th", "เท 3 มิลลิลิตรลงฝ่ามือ; ล้างมือก่อนใช้ และทาที่แผลหลังใช้ และทาที่หนังศีรษะก่อนใช้"]
] as const)("keeps Wash local when the applications have independent activities without amounts in %s", (locale, source) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.target?.text)).toEqual([undefined, undefined, "wound", "scalp"]);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([3, undefined, undefined, undefined]);
    const wash = rows[1].syntax!.instructionGraph!.actions[0];
    expect(wash.predicate.lemma).toBe("wash");
    expect(wash.args).toContainEqual(expect.objectContaining({ role: "activity", relation: "before" }));
    expect(rows.map(row => row.schedule?.recurrence?.activityTiming?.map(t => t.relation)))
      .toEqual([undefined, undefined, ["after"], ["before"]]);
  }
});
