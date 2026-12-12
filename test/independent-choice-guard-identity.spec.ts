import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it("keeps separate choice groups when a PRN has its own Time range and shares a fronted indication", () => {
  const value = parseSig("If dizzy, take 1 tablet at noon or as needed; If SBP > 160, take 2 tablets every morning or once daily");
  for (const input of [value.meta.canonical.course!, value.fhir, value.fhirNext]) {
    const doses = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(doses.map(d => d.amounts?.[0].quantity?.value)).toEqual([1, 1, 2, 2]);
    expect(doses[0].choice?.groupId).toBeTruthy();
    expect(doses[2].choice?.groupId).toBeTruthy();
    expect(doses[0].choice!.groupId).not.toBe(doses[2].choice!.groupId);
    for (const offset of [0, 2]) {
      const a = doses[offset].choice!, b = doses[offset + 1].choice!;
      expect(a.groupId).toBe(b.groupId);
      expect(a.branchId).not.toBe(b.branchId);
    }
    for (const dose of doses.slice(0, 2)) {
      expect(dose.asNeeded).toBe(true);
      expect(dose.syntax?.prn?.reason?.text).toBe("dizziness");
      expect(dose.predicate).toBeUndefined();
    }
    for (const dose of doses.slice(2)) {
      expect(dose.asNeeded).toBeFalsy();
      expect(dose.predicate).toMatchObject({ name: "sbp", operation: "gt", value: 160 });
    }
  }
});
