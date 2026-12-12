import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

describe("mixed explicitly linked recipients", () => {
  it("keeps separate timed administrations within the first alternative", () => {
    const result = parseSig(
      "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
      "rub to form foam; clean external intimate area; then rinse with clean water after use " +
      "and apply to the wound and apply to the scalp and apply to the arm or apply to the face after use; " +
      "use in the morning in the evening. Do not douche the vagina"
    );

    for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
      const rows = course.stages.flatMap(stage => stage.administrations).filter(row => row.choice);
      expect(rows.map(row => row.target?.text?.toLowerCase())).toEqual(["wound", "scalp", "arm", "face"]);
      expect(rows.map(row => row.schedule?.recurrence?.activityTiming?.[0]?.relation))
        .toEqual(["after", "after", "after", "after"]);
      expect(new Set(rows.map(row => row.choice?.groupId)).size).toBe(1);
      const [first, second, third, fourth] = rows.map(row => row.choice?.branchId);
      expect(first).toBeDefined();
      expect(second).toBe(first);
      expect(third).toBe(first);
      expect(fourth).toBeDefined();
      expect(fourth).not.toBe(first);
    }
    expect(result.longText.match(/do not douche the vagina/ig)).toHaveLength(1);
  }, 90_000);
  it("keeps all timed recipients when both AND and OR precede a separately timed support", () => {
    const result = parseSig(
      "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
      "rub to form foam; clean external intimate area; then rinse with clean water after use " +
      "and apply to the wound and apply to the scalp and apply to the arm and apply to the face " +
      "or apply to the hand or apply to the back after use; " +
      "use in the morning in the evening. Do not douche the vagina"
    );
    for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
      const rows = course.stages.flatMap(stage => stage.administrations).filter(row => row.choice);
      expect(rows.map(row => row.target?.text?.toLowerCase()))
        .toEqual(["wound", "scalp", "arm", "face", "hand", "back"]);
      expect(rows.map(row => row.schedule?.recurrence?.activityTiming?.map(timing => timing.relation)))
        .toEqual([["after"], ["after"], ["after"], ["after"], ["after"], ["after"]]);
      expect(new Set(rows.map(row => row.choice?.groupId)).size).toBe(1);
      const branches = rows.map(row => row.choice?.branchId);
      expect(branches.slice(0, 4)).toEqual(Array(4).fill(branches[0]));
      expect(new Set(branches).size).toBe(3);
    }
    expect(result.longText.match(/do not douche the vagina/ig)).toHaveLength(1);
  }, 90_000);
});
