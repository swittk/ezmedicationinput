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
