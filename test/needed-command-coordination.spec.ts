import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2,
  durationValue: 7, durationUnit: FhirPeriodUnit.Day, eventClock: { HS: "22:00" } };
const procedure = "Rinse the scalp once daily as needed";
const dose = "take 2 capsules at bedtime.";

function views(source: string, locale: "en" | "th" = "en") {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext)),
    JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course)))];
}

function checkChoice(source: string, locale: "en" | "th", measured: boolean) {
  for (const input of views(source, locale)) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    const [a, b] = rows;
    expect(a.asNeeded).toBe(true);
    expect(a.syntax?.prn?.reason).toBeUndefined();
    expect(b.asNeeded).toBeFalsy();
    expect(a.choice?.groupId).toBeTruthy();
    expect(b.choice?.groupId).toBe(a.choice?.groupId);
    expect(b.choice?.branchId).not.toBe(a.choice?.branchId);
    expect(() => nextDueDoses(input, query)).toThrow(/alternativeChoices/u);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrow(/alternativeChoices/u);
    if (measured) {
      const other = { ...query, alternativeChoices: { [b.choice!.groupId]: b.choice!.branchId } };
      expect(nextDueDoses(input, other)).toEqual(["2027-01-04T22:00:00+00:00", "2027-01-05T22:00:00+00:00"]);
      expect(calculateTotalUnits({ ...other, dosage: input })).toMatchObject({ totalUnits: 14, unit: "cap" });
    }
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(" or ");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("หรือ");
  }
}

it("retains the choice between an indicated rinse and a measured bedtime administration", () => {
  checkChoice(procedure + " or " + dose, "en", true);
});

it("retains both the optional rinse and the required bedtime dose under conjunction", () => {
  for (const input of views(procedure + " and " + dose)) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows.every(m => !m.choice)).toBe(true);
    expect(rows[0].asNeeded).toBe(true);
    expect(rows[0].syntax?.prn?.reason).toBeUndefined();
    expect(rows[0].schedule?.recurrence?.anchors).toBeUndefined();
    expect(rows[1].asNeeded).toBeFalsy();
    expect(rows[1].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "cap" });
    expect(nextDueDosesDetailed(input, query).map(d => [d.time, d.asNeeded])).toEqual([
      ["2027-01-04T09:00:00+00:00", true], ["2027-01-04T22:00:00+00:00", false]
    ]);
  }
});

it("keeps the Thai indication on the first dose and the second dose selectable", () => {
  checkChoice("รับประทาน 1 เม็ดเมื่อจำเป็น หรือรับประทาน 2 แคปซูลก่อนนอน", "th", true);
});

it("preserves an alternative topical administration with its own anatomical site", () => {
  checkChoice("Take 1 tablet as needed or apply a thin layer to the arm.", "en", false);
});

it("retains a configured indication when its entire wording coincides with a coordinator", () => {
  const reason = { text: "or", coding: { system: "urn:clinic", code: "indication", display: "Clinic code" } };
  const options = { locale: "en" as const, prnReasonMap: { or: reason } };
  const p = parseSig("Take 1 tablet as needed or take 2 capsules at bedtime.", options);
  expect(p.meta.canonical.clauses[0].prn?.reason).toMatchObject(reason);
});

it("offers only a real indication to the resolver across the coordination", () => {
  const calls: string[] = [];
  const p = parseSig(procedure + " or take 1 tablet twice daily as needed for zorvox.", {
    locale: "en", prnReasonResolvers: request => {
      calls.push(request.text);
      return { coding: { system: "urn:clinic", code: "custom" } };
    }
  });
  expect(p.meta.leftoverText).toBeFalsy();
  expect(calls).toEqual(["zorvox"]);
  expect(p.meta.canonical.clauses.map(c => c.prn?.reason?.text)).toEqual([undefined, "zorvox"]);
});
