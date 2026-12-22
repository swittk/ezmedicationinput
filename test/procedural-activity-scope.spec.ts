import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

describe("procedural Activity scope across coordinated recipients", () => {
  it("keeps after use on Wash while the qualitative Apply retains its own cadence", () => {
    const parsed = parseSig(
      "Apply a thin layer to the left cheek twice daily. Avoid contact with the eyes and wash the hands after use.",
      { locale: "en" }
    );
    for (const source of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
      const input = JSON.parse(JSON.stringify(source));
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members[0].target?.text).toBe("left cheek");
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(members[0].schedule?.recurrence?.activityTiming).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("Apply a thin layer twice daily to the left cheek");
      expect(en).toContain("Avoid contact with the eyes");
      expect(en).toMatch(/wash hands after use/i);
      expect(en.match(/after use/gi)).toHaveLength(1);
      expect(th).toContain("ล้างมือหลังใช้");
      expect(th.match(/หลังใช้/g)).toHaveLength(1);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps a shared Activity on both independently measured application sites", () => {
    const parsed = parseSig("Apply 1 g to the cheek and 2 g to the neck after use.", { locale: "en" });
    expect(parsed.meta.leftoverText).toBeFalsy();
    const scopes = [];
    for (const source of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext,
      toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const input = JSON.parse(JSON.stringify(source));
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.target?.text)).toEqual(["cheek", "neck"]);
      expect(members.map(member => member.amounts?.[0]?.quantity)).toMatchObject([
        { value: 1, unit: "g" }, { value: 2, unit: "g" }
      ]);
      expect(members.map(member => member.amounts?.length)).toEqual([1, 1]);
      expect(members.map(member => member.choice)).toEqual([undefined, undefined]);
      expect(nextDueDoses(input, {
        orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 3
      })).toEqual([]);
      scopes.push(members.map(member => member.schedule?.recurrence?.activityTiming?.map(timing =>
        [timing.relation, timing.activity.coding?.code]) ?? []));
      expect(JSON.stringify(input)).toBe(before);
    }
    // The last Activity can attach to the elliptical neck application or to both applications.
    const afterUse = ["after", "use"];
    const [canonicalScope, ...wireScopes] = scopes;
    expect([[[], [afterUse]], [[afterUse], [afterUse]]]).toContainEqual(canonicalScope);
    for (const wireScope of wireScopes) expect(wireScope).toEqual(canonicalScope);
  });
});
