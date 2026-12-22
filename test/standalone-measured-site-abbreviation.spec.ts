import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages, type ParseOptions
} from "../src";

const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
  timeZone: "UTC", durationValue: 2, durationUnit: "d" as const, limit: 4 };
function freshViews(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(value => JSON.parse(JSON.stringify(value)) as typeof value);
}
describe("standalone measured abbreviation recipient", () => {
  it.each([
    ["OD", "right eye", 4], ["RE", "right eye", 4],
    ["OS", "left eye", 4], ["LE", "left eye", 4],
    ["OU", "both eyes", 8], ["BE", "both eyes", 8],
  ] as const)("keeps the true one-drop amount and the BID recipient of %s only", (site, target, total) => {
    for (const wire of freshViews("Instill 1 drop " + site + " only BID")) {
      const visits = nextDueDosesDetailed(wire, query);
      expect(visits.map(v => v.time.slice(11, 16))).toEqual(["08:00", "20:00", "08:00", "20:00"]);
      for (const { administration } of visits) {
        expect(administration.target?.text).toBe(target + " only");
        expect(administration.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "drop" });
      }
      expect(calculateTotalUnits({ ...query, dosage: wire }).totalUnits).toBe(total);
    }
  });

  it("does not transfer a focused left recipient onto the later right-eye dose", () => {
    for (const wire of freshViews("Instill 1 drop OS only BID. 2 drops OD at 20:00")) {
      const right = nextDueDosesDetailed(wire, query).filter(v => v.administration.amounts?.[0]?.quantity?.value === 2);
      expect(right.length).toBeGreaterThan(0);
      for (const visit of right) {
        expect(visit.administration.target?.text).toBe("right eye");
        expect(visit.time.slice(11, 16)).toBe("20:00");
      }
    }
  });

  it("leaves an oral administration oral and a signed direction non-executable", () => {
    for (const wire of freshViews("Take 1 tablet OS only BID", { context: { dosageForm: "tablet" } })) {
      for (const s of importCanonicalCourse(wire).stages) for (const a of s.administrations)
        expect(a.target?.text).toBeUndefined();
      expect(calculateTotalUnits({ ...query, dosage: wire }).totalUnits).toBe(4);
    }
    for (const wire of freshViews("Do not instill 1 drop OS only BID"))
      expect(nextDueDosesDetailed(wire, query)).toHaveLength(0);
  });

  it("keeps the independently authored capsule at noon, not at the ocular recipient", () => {
    const left = "Instill 1 drop OS only BID", right = "Take 2 capsules at noon";
    for (const source of [left + ". " + right, right + ". " + left]) for (const wire of freshViews(source)) {
      const visits = nextDueDosesDetailed(wire, query);
      const capsule = visits.find(v => v.time.slice(11,16) === "12:00")!;
      expect(capsule.administration.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "cap" });
      expect(capsule.administration.target).toBeUndefined();
      expect(visits.some(v => v.administration.target?.text === "left eye only")).toBe(true);
    }
  });
});
