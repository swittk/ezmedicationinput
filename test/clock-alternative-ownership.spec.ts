import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const start = "2027-01-04T00:00:00Z";
const query = {
  orderedAt: start, from: start, timeZone: "UTC", limit: 2,
  durationValue: 7, durationUnit: FhirPeriodUnit.Day
};

function views(source: string, locale: string) {
  const result = parseSig(source, { locale });
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir), toFhirR5Dosages(result.fhirNext)].map(value => JSON.parse(JSON.stringify(value)));
}

it.each([
  ["en", "Instill 1 drop in the left eye at 20:00 instill 2 drops in the right eye at 08:00 or 09:00."],
  ["th", "หยอดตาซ้าย 1 หยด เวลา 20:00 น. หยอดตาขวา 2 หยด เวลา 08:00 น. หรือ 09:00 น."]
])("keeps the left dose required under either right-eye clock in %s", (locale, source) => {
  for (const dosage of views(source, locale)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(m => [m.target?.text, m.amounts?.[0]?.quantity?.value, !!m.choice]))
      .toEqual([["left eye", 1, false], ["right eye", 2, true], ["right eye", 2, true]]);
    expect(() => nextDueDosesDetailed(dosage, query)).toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [i, time] of ["08:00", "09:00"].entries()) {
      const choice = rows[i + 1].choice!;
      const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDosesDetailed(dosage, options).map(d => [d.time.slice(11, 16), d.administration.target?.text]))
        .toEqual([[time, "right eye"], ["20:00", "left eye"]]);
      expect(calculateTotalUnits({ ...options, dosage })).toMatchObject({ unit: "drop", totalUnits: 21 });
    }
  }
});

it("keeps two clocked eyes in separate groups when both give a choice", () => {
  const text = "Instill 1 drop in the left eye at 20:00 or 21:00 instill 2 drops in the right eye at 08:00 or 09:00.";
  for (const dosage of views(text, "en")) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(4);
    const left = rows[1].choice!, right = rows[3].choice!;
    expect(left.groupId).not.toBe(right.groupId);
    const options = { ...query, alternativeChoices: { [left.groupId]: left.branchId, [right.groupId]: right.branchId } };
    expect(nextDueDosesDetailed(dosage, options).map(d => [d.time.slice(11, 16), d.administration.target?.text]))
      .toEqual([["09:00", "right eye"], ["21:00", "left eye"]]);
    expect(calculateTotalUnits({ ...options, dosage })).toMatchObject({ unit: "drop", totalUnits: 21 });
  }
});

it("keeps a clocked eye dose and a subsequent tablet interval", () => {
  const source = "Instill 1 drop in the left eye at 20:00 take 1 tablet every 8 hours.";
  for (const dosage of views(source, "en")) {
    expect(nextDueDosesDetailed(dosage, { ...query, limit: 4 }).map(d => [d.time.slice(11, 16),
      d.administration.amounts?.[0]?.quantity?.unit])).toEqual([
      ["00:00", "tab"], ["08:00", "tab"], ["16:00", "tab"], ["20:00", "drop"]
    ]);
    expect(() => calculateTotalUnits({ dosage, ...query }))
      .toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
  }
});

it("preserves an explicit alternative between the eyes", () => {
  const source = "Instill 1 drop in the left eye at 20:00 or instill 2 drops in the right eye at 08:00 or 09:00.";
  for (const dosage of views(source, "en")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map(m => m.choice!.groupId)).size).toBe(1);
    expect(new Set(rows.map(m => m.choice!.branchId)).size).toBe(3);
    const first = rows[0].choice!;
    const options = { ...query, alternativeChoices: { [first.groupId]: first.branchId } };
    expect(calculateTotalUnits({ ...options, dosage })).toMatchObject({ unit: "drop", totalUnits: 7 });
  }
});
