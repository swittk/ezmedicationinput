import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC",
  eventClock: { MORN: "08:00", EVE: "18:00", HS: "22:00" }, durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function forms(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)];
}

it.each([
  ["Dissolve 2 tablets in water then drink each morning and evening.", true, true],
  ["Dissolve 2 tablets in water and drink each morning.", true, false],
  ["Take 2 tablets each morning and evening.", false, true]
] as const)("executes the entire recurring Event in %s", (source, prepared, evening) => {
  for (const value of forms(source)) {
    const input = JSON.parse(JSON.stringify(value));
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    const dose = members[0];
    expect(dose.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(dose.schedule?.recurrence?.anchors).toEqual(evening ? ["MORN", "EVE"] : ["MORN"]);
    if (prepared) {
      const graph = dose.syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["dissolve", "drink"]);
      expect(graph?.primaryOwnership).toMatchObject({ dose: { actionIndex: 0 }, administrationActionIndex: 1 });
    }
    const due: string[] = [];
    for (let day = 4; day <= 10; day++) {
      const date = "2027-01-" + (day < 10 ? "0" : "") + day;
      due.push(date + "T08:00:00+00:00");
      if (evening) due.push(date + "T18:00:00+00:00");
    }
    expect(nextDueDoses(input, { ...query, limit: due.length })).toEqual(due);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: due.length * 2, unit: "tab" });
  }
});

it.each([
  ["Instill 1 drop in each eye each morning and evening.", ["MORN", "EVE"], 28, "drop",
    "Instill 1 drop daily in the morning and in the evening in each eye.", "ตาข้างละ 1 หยด"],
  ["Take 1 tablet before each meal and at bedtime.", ["AC", "HS"], 28, "tab",
    "Take 1 tablet orally daily before meals and at bedtime.", "ก่อนอาหาร และ ก่อนนอน"],
  ["Take 1 tablet after each breakfast and dinner.", ["PCM", "PCV"], 14, "tab",
    "Take 1 tablet orally daily after breakfast and after dinner.", "หลังอาหารเช้า และ หลังอาหารเย็น"]
] as const)("preserves the selected relation and counts both positions in %s",
  (source, anchors, totalUnits, unit, en, th) => {
    for (const value of forms(source)) {
      const input = JSON.parse(JSON.stringify(value));
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].schedule?.recurrence?.anchors).toEqual(anchors);
      expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits, unit });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(th);
    }
  });

it("leaves an unclocked Activity undated", () => {
  for (const value of forms("Take 1 tablet after each bowel movement.")) {
    const input = JSON.parse(JSON.stringify(value));
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrow(/executable frequency/u);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("after each bowel movement");
  }
});
