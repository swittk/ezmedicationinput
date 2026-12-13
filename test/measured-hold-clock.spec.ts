import { expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

function courses(source: string, locale: "en" | "th" = "en") {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(value => JSON.parse(JSON.stringify(value)));
}

it.each([
  ["en", "dizzy", "Take 2 tablets at 06:00 and take 2 tablets at 07:00; if dizzy, omit 2 tablets at 07:00."],
  ["en", "dizzy", "Take 2 capsules at 06:00 and take 2 capsules at 07:00. If dizzy, avoid 2 capsules at 07:00."],
  ["th", "เวียนหัว", "รับประทาน 2 เม็ด เวลา 06:00 และรับประทาน 2 เม็ด เวลา 07:00 ถ้าเวียนหัว งด 2 เม็ด เวลา 07:00"]
] as const)("withholds only the selected measured dose at its own clock (%s)", (locale, name, input) => {
  const start = "2027-01-04T00:00:00Z";
  for (const dosage of courses(input, locale)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows.some(row => row.asNeeded)).toBe(false);
    expect(rows[0].predicate).toBeUndefined();
    expect(rows[1].predicate).toMatchObject({ kind: "not", condition: { kind: "state", name } });
    for (const dizzy of [true, false]) {
      const query = {
        orderedAt: start, from: start, timeZone: "UTC", limit: 2,
        evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { [name]: dizzy })
      };
      const due = nextDueDoses(dosage, query).filter(value => value.startsWith("2027-01-04"));
      expect(due.map(value => value.slice(11, 16))).toEqual(dizzy ? ["06:00"] : ["06:00", "07:00"]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits)
        .toBe(dizzy ? 2 : 4);
    }
  }
});

it.each([
  ["2 capsules", true],
  ["2 bottles", false],
  ["2 tablets of sugar", false]
] as const)("keeps a mismatched dose distinct from physical advice for %s", (object, unresolved) => {
  const input = "Take 2 tablets at 06:00 and take 2 tablets at 07:00. If dizzy, avoid " + object + " at 07:00.";
  for (const dosage of courses(input)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows.some(row => row.asNeeded || row.predicate)).toBe(false);
    expect(rows.some(row => row.conditionAllocationUnresolved)).toBe(unresolved);
  }
});

it.each([
  ["en", "pastilles", "Take 2 tablets at 06:00 and take 2 tablets at 07:00. If dizzy, avoid 2 pastilles at 07:00."],
  ["th", "เม็ด", "รับประทาน 2 เม็ด เวลา 06:00 และรับประทาน 2 เม็ด เวลา 07:00. ถ้าเวียนหัว งด 2 เม็ด เวลา 07:00"]
] as const)("respects a separate configured object even when it doubles as a dose unit (%s)", (locale, unit, source) => {
  const parsed = parseSig(source, {
    locale, unitMap: { [unit]: "tab" },
    instructionConceptMap: { [unit]: { role: AdviceArgumentRole.Object, code: "sweets", display: "sweets" } }
  });
  const rows = parsed.meta.canonical.course!.stages[0].administrations;
  expect(rows).toHaveLength(2);
  expect(rows.some(row => row.predicate || row.asNeeded || row.conditionAllocationUnresolved)).toBe(false);
});

it("keeps successive measured holds on the same named member of a mixed coordination", () => {
  const input = "Take 1 tablet at 06:00 or take 2 tablets at 07:00 and take 3 tablets at 08:00; " +
    "if dizzy, omit 2 tablets at 07:00; if nausea, omit 2 tablets at 07:00.";
  for (const dosage of courses(input)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => {
      const quantity = row.amounts?.[0]?.quantity;
      if (!quantity) throw new Error("Expected a measured quantity on each administration");
      return quantity.value;
    })).toEqual([1, 2, 3]);
    expect(rows.some(row => row.conditionAllocationUnresolved)).toBe(false);
    expect(rows.map(row => row.predicate)).toMatchObject([undefined, { kind: "all", conditions: [
      { kind: "not", condition: { name: "dizzy" } }, { kind: "not", condition: { name: "nausea" } }
    ] }, undefined]);
  }
});

it("keeps a mismatched clock unresolved even when both amounts match", () => {
  const input = "Take 2 tablets at 06:00 and take 2 tablets at 07:00; if dizzy, omit 2 tablets at 09:00.";
  for (const dosage of courses(input)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.some(row => row.predicate)).toBe(false);
    expect(rows.some(row => row.conditionAllocationUnresolved)).toBe(true);
  }
});

it.each(["and", "or"])("keeps the bedtime warning off the following noon dose with %s", link => {
  const input = "Take 1 tablet at bedtime " + link + " take 2 tablets at noon. Hold the bedtime dose on Tuesday.";
  for (const dosage of courses(input)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.excludedWeekdays)).toEqual([["tue"], undefined]);
    expect(rows.map(row => row.additionalInstructions?.map(a => a.text) ?? []))
      .toEqual([["Hold the bedtime dose on Tuesday"], []]);
  }
});

it("keeps the conditional hold on the selected weekday in both short labels", () => {
  const source = "Take 1 tablet at 20:00 on Mondays and Thursdays, hold 1 tablet on Monday if dizzy.";
  for (const dosage of courses(source)) {
    const en = formatSig(dosage, "short", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(dosage, "short", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/hold 1 tablet on Monday if dizzy/gi)).toHaveLength(1);
    expect(th.match(/งด[^.]*วันจันทร์[^.]*ถ้าเวียนศีรษะ/g)).toHaveLength(1);
  }
});
