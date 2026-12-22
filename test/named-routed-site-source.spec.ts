import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const options = { from, orderedAt: from, timeZone: "UTC", limit: 2, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
function views(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]
    .map(value => structuredClone(value));
}

it.each([
  ["ฉีดอินซูลิน 5 ยูนิตใต้ผิวหนังที่หน้าท้องหรือต้นขา สลับตำแหน่งทุกครั้ง ห้ามฉีดบริเวณที่ช้ำ", 5, ["rotate", "inject"]],
  ["ฉีดอินซูลิน 7 ยูนิตใต้ผิวหนังที่หน้าท้องหรือต้นขา ห้ามฉีดบริเวณที่ช้ำ", 7, ["inject"]],
  ["Inject insulin 5 units subcutaneously into the abdomen or thigh", 5, []],
] as const)("retains one measured dose, both coded alternatives, and original advice: %s", (source, value, expected) => {
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.amounts?.[0]?.quantity).toMatchObject({ value, unit: "U" });
    expect(row.route?.coding?.[0]?.code).toBe("34206005");
    expect(row.syntax?.administrationTargetGroup).toMatchObject({ coordination: "disjunction",
      targets: [{ coding: { code: "302553009" } }, { coding: { code: "68367000" } }] });
    expect(row.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma) ?? []).toEqual(expected);
    if (expected.length) {
      const warning = row.syntax?.instructionGraph?.actions.find(action => action.polarity === "negate");
      expect(warning?.args[0]?.text).toBe("บริเวณที่ช้ำ");
    }
    expect(nextDueDosesDetailed(dosage, options)).toEqual([]);
    expect(() => calculateTotalUnits({ ...options, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps the separately timed measured medicine due without giving its Clock to the named injection", () => {
  for (const dosage of views("Inject insulin 5 units subcutaneously into the abdomen or thigh. Take 2 capsules daily at 12:00.")) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.amounts?.[0]?.quantity?.value, row.amounts?.[0]?.quantity?.unit]))
      .toEqual([[5, "U"], [2, "cap"]]);
    expect(nextDueDosesDetailed(dosage, options).map(event =>
      [event.time.slice(11, 16), event.administration.amounts?.[0]?.quantity?.value,
        event.administration.amounts?.[0]?.quantity?.unit])).toEqual([["12:00", 2, "cap"], ["12:00", 2, "cap"]]);
  }
});

it("leaves an independently signed named injection non-executable", () => {
  for (const dosage of views("ห้ามฉีดอินซูลิน 5 ยูนิตใต้ผิวหนังที่หน้าท้องหรือต้นขา")) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.every(row => !row.amounts?.length)).toBe(true);
    const warning = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []).find(action => action.polarity === "negate");
    expect(warning?.predicate.lemma).toBe("inject");
    expect(nextDueDosesDetailed(dosage, options)).toEqual([]);
  }
});
