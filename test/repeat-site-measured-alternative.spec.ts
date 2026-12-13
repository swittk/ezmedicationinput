import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages, type ParseOptions
} from "../src/index";

const start = "2027-01-01T00:00:00Z", initial = "Instill 1 drop in the right eye now, then ";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 3, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
const right = "1290032005", left = "1290031003";
const siteFirst = "in the left eye every 6 hours", timeFirst = "every 6 hours in the left eye";
function views(source: string, options?: ParseOptions) {
  const result = parseSig(source, options);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

it.each([siteFirst, timeFirst])("keeps the immediate dose outside the choice after repeat %s", head => {
  for (const dosage of views(initial + "repeat " + head + " or instill 2 drops at bedtime.")) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1, 2]);
    const first = stages[0].administrations[0], [repeat, other] = stages[1].administrations;
    expect(first.choice).toBeUndefined();
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(repeat.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    expect(other.schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect([first, repeat, other].map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 1, 2]);
    const a = repeat.choice!, b = other.choice!;
    expect(a.groupId).toBe(b.groupId);
    expect(a.branchId).not.toBe(b.branchId);
    expect(() => nextDueDosesDetailed(dosage, query))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    expect(() => calculateTotalUnits({ dosage, ...query }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    const interval = { ...query, alternativeChoices: { [a.groupId]: a.branchId } };
    const bedtime = { ...query, alternativeChoices: { [b.groupId]: b.branchId } };
    expect(nextDueDosesDetailed(dosage, interval).map(e => [e.time.slice(11, 16), e.administration.target?.coding?.[0]?.code]))
      .toEqual([["00:00", right], ["06:00", left], ["12:00", left]]);
    expect(nextDueDosesDetailed(dosage, bedtime).map(e => [e.time.slice(11, 16), e.administration.amounts?.[0].quantity?.value]))
      .toEqual([["00:00", 1], ["22:00", 2], ["22:00", 2]]);
    expect(calculateTotalUnits({ dosage, ...interval }).totalUnits).toBe(8);
    expect(calculateTotalUnits({ dosage, ...bedtime }).totalUnits).toBe(5);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/immediately.*right eye.*choose one.*left eye or instill 2 drops at bedtime/i);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
      .toMatch(/ตาขวา.*ทันที.*เลือก.*ตาซ้าย.*หรือ.*2 หยด.*ก่อนนอน/u);
  }
});
