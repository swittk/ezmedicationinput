import { expect, it } from "vitest";
import {
  FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages
} from "../src/index";

it.each([
  ["Wash the face or apply to the wound.", "", "", ["Wash", "Apply"], ["face", "wound"], [0, 1]],
  ["Apply to the wound or wash the face", "", "", ["Apply", "Wash"], ["wound", "face"], [0, 1]],
  ["wash the face or apply to the wound", "Pour 2 mL into the palm; ", "", ["Wash", "Apply"], ["face", "wound"], [0, 1]],
  ["Wash the face or apply to the wound", "", "; use in the morning.", ["Wash", "Apply"], ["face", "wound"], [0, 1]],
  ["Wash the face or wash the hands and apply to the scalp", "", "", ["Wash", "Wash", "Apply"], ["face", "hands", "scalp"], [0, 1, 1]],
  ["Wash the hands and wash the face or apply to the scalp", "", "", ["Wash", "Wash", "Apply"], ["hands", "face", "scalp"], [0, 0, 1]],
  ["Wash the hands or wash the face or apply to the scalp", "", "", ["Wash", "Wash", "Apply"], ["hands", "face", "scalp"], [0, 1, 2]]
] as const)("retains independently selected sites, actions and branch scope: %s (%s / %s)",
  (body, before, after, methods, sites, branchOrder) => {
    const parsed = parseSig(before + body + after, { locale: "en" });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const wire of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const course = importCanonicalCourse(wire), start = before ? 1 : 0;
      const rows = projectCanonicalCourse(course).fhir;
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(start + methods.length + (after ? 1 : 0));
      const offered = members.slice(start, start + methods.length).map(member => member.choice!);
      expect(offered[0].groupId).toBeTruthy();
      const branches = [...new Set(offered.map(c => c.branchId))];
      for (let index = 0; index < methods.length; index++) {
        const row = rows[start + index];
        expect(offered[index].groupId).toBe(offered[0].groupId);
        expect(branches.indexOf(offered[index].branchId)).toBe(branchOrder[index]);
        expect([row.method?.text, row.site?.text]).toEqual([methods[index], sites[index]]);
        expect(row.doseAndRate?.length ?? 0).toBe(0);
      }
      if (before) {
        expect(members[0].choice).toBeUndefined();
        expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "mL" });
      }
      if (after) {
        expect(members[members.length - 1].choice).toBeUndefined();
        expect(rows[rows.length - 1].timing?.repeat?.when).toEqual(["MORN"]);
      }
      const from = "2027-01-04T00:00:00Z";
      expect(() => nextDueDoses(wire, { from, orderedAt: from, timeZone: "UTC",
        durationValue: 1, durationUnit: FhirPeriodUnit.Day, limit: 1 }))
        .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    }
  });

it("keeps provider site identities on their own actions", () => {
  const result = parseSig("Apply to the clinic zone or wash the face", {
    locale: "en", siteCodeMap: {
      "clinic zone": { text: "clinic zone", coding: { code: "registered-zone", display: "Registered zone" }, treatmentLocus: true },
      face: { text: "face", coding: { code: "registered-face", display: "Registered face" }, treatmentLocus: true }
    }
  });
  for (const wire of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext)), toFhirR5Dosages(result.fhir, result.course)]) {
    const rows = projectCanonicalCourse(importCanonicalCourse(wire)).fhir;
    expect(rows.map(row => [row.method?.text, row.site?.coding?.[0].code]))
      .toEqual([["Apply", "registered-zone"], ["Wash", "registered-face"]]);
  }
});

it.each([
  ["Apply to the wound after use or apply to the scalp before use or apply to the clinic zone at bedtime", "practice-site"],
  ["ทาแผลหลังใช้ หรือ ทาหนังศีรษะก่อนใช้ หรือ ทาแขนก่อนนอน", "53120007"]
])("keeps the selected Site then Time on their own undosed alternative: %s", (source, lastCode) => {
  const parsed = parseSig(source, { siteCodeMap: {
    "clinic zone": { text: "clinic zone", coding: { system: "urn:clinic", code: "practice-site" } }
  } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations;
    expect(rows.map(m => [m.target?.text, m.schedule?.recurrence?.activityTiming?.[0].relation,
      m.schedule?.recurrence?.anchors, m.amounts?.length ?? 0])).toEqual([
      ["wound", "after", undefined, 0], ["scalp", "before", undefined, 0],
      [lastCode === "practice-site" ? "clinic zone" : "arm", undefined, ["HS"], 0]
    ]);
    expect(rows[2].target?.coding?.[0].code).toBe(lastCode);
    expect(rows[0].choice?.groupId).toBeTruthy();
    expect(rows.every(m => m.choice?.groupId === rows[0].choice?.groupId)).toBe(true);
    expect(new Set(rows.map(m => m.choice?.branchId)).size).toBe(3);
  }
});

it("does not turn a prohibition with the same Site and Time into a positive administration", () => {
  const parsed = parseSig("Do not apply to the arm at bedtime");
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].syntax?.instructionGraph?.actions).toContainEqual(expect.objectContaining({ polarity: "negate" }));
    expect(rows[0].method).toBeUndefined();
    expect(rows[0].schedule).toBeUndefined();
    expect(rows[0].amounts?.length ?? 0).toBe(0);
  }
});
