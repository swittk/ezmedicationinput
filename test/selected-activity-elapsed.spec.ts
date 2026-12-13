import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

describe("Elapsed time selected inside an activity", () => {
  it.each([
    ["Apply to the wound after use or apply to the scalp before use for 5 seconds", "after use", "before use for 5 seconds"],
    ["Apply to the wound after use for 5 seconds or apply to the scalp before use", "after use for 5 seconds", "before use"],
    ["Apply to the wound after use for 5 seconds or apply to the scalp before use for 3 seconds",
      "after use for 5 seconds", "before use for 3 seconds"]
  ])("keeps each duration and relation on its own option in %s", (source, first, second) => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const dosage of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
      structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(dosage).stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(members[0].choice?.groupId).toBeTruthy();
      expect(members[1].choice?.groupId).toBe(members[0].choice?.groupId);
      expect(members[1].choice?.branchId).not.toBe(members[0].choice?.branchId);
      expect(members[0].text).toContain(first);
      expect(members[0].text).not.toContain("before use");
      expect(members[1].text).toContain(second);
      expect(members[1].text).not.toContain("after use");
    }
  });
});
