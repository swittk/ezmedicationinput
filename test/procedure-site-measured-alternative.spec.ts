import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages, type ParseOptions
} from "../src/index";

const start = "2027-01-01T00:00:00Z", initial = "Instill 1 drop in the right eye now, then ";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 3, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
const right = "1290032005";
const siteFirst = "in the left eye every 6 hours", timeFirst = "every 6 hours in the left eye";
function views(source: string, options?: ParseOptions) {
  const result = parseSig(source, options);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

const options: ParseOptions = { instructionActionMap: {
  inspect: { code: "recheck", display: "Inspect", semanticClass: "repeat", procedural: true,
    realizer: "relation-duration", acceptsAmount: true, definesDose: false }
} };

it.each([siteFirst, timeFirst])("keeps a declared procedure separate from the amount after %s", head => {
  for (const dosage of views(initial + "inspect " + head + " or instill 2 drops at bedtime.", options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1, 2]);
    const first = stages[0].administrations[0], [procedure, other] = stages[1].administrations;
    expect(first.choice).toBeUndefined();
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect([first, procedure, other].map(m => m.amounts?.[0]?.quantity?.value)).toEqual([1, undefined, 2]);
    expect(procedure.schedule?.recurrence).toBeUndefined();
    expect(other.schedule?.recurrence?.anchors).toEqual(["HS"]);
    const a = procedure.choice!, b = other.choice!;
    expect(a.groupId).toBe(b.groupId);
    expect(a.branchId).not.toBe(b.branchId);
    const required = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDosesDetailed(dosage, query)).toThrowError(required);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(required);
    const inspect = { ...query, alternativeChoices: { [a.groupId]: a.branchId } };
    const bedtime = { ...query, alternativeChoices: { [b.groupId]: b.branchId } };
    expect(nextDueDosesDetailed(dosage, inspect).map(e => [e.time.slice(11, 16), e.administration.target?.coding?.[0]?.code]))
      .toEqual([["00:00", right]]);
    expect(calculateTotalUnits({ dosage, ...bedtime }).totalUnits).toBe(5);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/choose one.*inspect.*left eye.*every 6 hours or instill 2 drops at bedtime/i);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
      .toMatch(/เลือก.*ตาซ้าย.*ทุก 6 ชั่วโมง.*หรือ.*2 หยด.*ก่อนนอน/u);
  }
});
