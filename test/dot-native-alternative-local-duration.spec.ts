import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Apply to the wrist after use or apply to the ankle before use for 6 minutes or apply to the scalp after use",
    { value: 6, unit: "min" }],
  ["ทาที่แขนหลังใช้ หรือ ทาที่หนังศีรษะก่อนใช้เป็นเวลา 3 วัน หรือ ทาที่ใบหน้าหลังใช้",
    { value: 3, unit: "d" }]
] as const)("retains the selected duration only on the authored topical alternative: %s", (input, duration) => {
  const p = parseSig(input);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const raw of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const view = JSON.parse(JSON.stringify(raw));
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    const scopes = rows.map(row => {
      const course = row.schedule?.recurrence?.courseLength;
      return course && { value: course.value, unit: course.code ?? course.unit };
    });
    expect(scopes).toEqual([undefined, duration, undefined]);
    expect(rows.map(row => row.schedule?.recurrence?.activityTiming?.[0]?.relation)).toEqual(["after", "before", "after"]);
    const sites = rows.map(row => row.target?.coding?.[0]?.code);
    expect(sites.every(Boolean)).toBe(true);
    expect(new Set(sites).size).toBe(3);
    expect(rows.every(row => !row.amounts?.length && row.choice?.groupId === rows[0].choice?.groupId)).toBe(true);
    expect(new Set(rows.map(row => row.choice?.branchId)).size).toBe(3);
  }
});
