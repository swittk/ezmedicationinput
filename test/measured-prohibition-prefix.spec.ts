import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-01T00:00:00Z";
const timing = {
  orderedAt: start, from: start, timeZone: "UTC",
  frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } }
};
const morning = "2027-01-01T08:00:00+00:00";
const daily = [morning, "2027-01-02T08:00:00+00:00"];

function check(source: string, amounts: number[], verbs: string[], target: number, mode: "choice" | "single" | "both") {
  const p = parseSig(source);
  const original = structuredClone(p);
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const dosage = JSON.parse(JSON.stringify(wire));
    const before = structuredClone(dosage);
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual(amounts);
    for (const [i, row] of rows.entries()) {
      const actions = row.syntax?.instructionGraph?.actions ?? [];
      const applies = amounts[i] === target;
      expect(actions.map(a => [a.predicate.lemma, a.force, a.polarity])).toEqual(
        applies ? verbs.map(v => [v, "warning", "negate"]) : []);
      if (applies) {
        expect(actions[verbs.length - 1].args[0]).toMatchObject({
          role: "amount", quantity: { value: target, unit: "tab" }
        });
        if (verbs.length === 2) expect(actions[1].polaritySource).toBe("shared");
      }
    }
    for (const locale of ["en", "th"] as const) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      for (const verb of verbs) {
        const negative = locale === "en" ? "do not " + verb : verb === "crush" ? "ห้ามบด" : "ห้ามเคี้ยว";
        expect(label.toLowerCase().split(negative).length - 1).toBe(amounts.filter(n => n === target).length);
      }
    }
    if (mode === "choice") {
      expect(() => nextDueDoses(dosage, { ...timing, limit: 2 })).toThrowError(
        expect.objectContaining({ code: "alternative-choice-required" }));
      expect(() => calculateTotalUnits({ dosage, ...timing, durationValue: 2, durationUnit: "d" }))
        .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      expect(rows[0].choice!.groupId).toBe(rows[1].choice!.groupId);
      expect(rows[0].choice!.branchId).not.toBe(rows[1].choice!.branchId);
      for (const [i, row] of rows.entries()) {
        const { groupId, branchId } = row.choice!;
        const opts = { ...timing, alternativeChoices: { [groupId]: branchId } };
        const twice = amounts[1] === 1 && i === 1;
        expect(nextDueDoses(dosage, { ...opts, limit: 2 })).toEqual(
          twice ? [morning, "2027-01-01T20:00:00+00:00"] : daily);
        expect(calculateTotalUnits({ dosage, ...opts, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: i === 0 ? 2 : 4, unit: "tab", quantityKind: "scheduled" });
      }
    } else {
      expect(rows.every(row => !row.choice)).toBe(true);
      expect(nextDueDoses(dosage, { ...timing, limit: 2 })).toEqual(
        mode === "single" ? daily : [morning, "2027-01-01T22:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: mode === "single" ? 4 : 6, unit: "tab", quantityKind: "scheduled" });
    }
    expect(dosage).toEqual(before);
  }
  expect(p).toEqual(original);
}

it("binds a leading measured prohibition to the second matching alternative", () => {
  check("Do not crush 2 tablets; take 1 tablet daily or take 2 tablets daily", [1, 2], ["crush"], 2, "choice");
});

it("keeps a Thai leading prohibition on the selected two-tablet alternative", () => {
  check("ห้ามบด 2 เม็ด; รับประทาน 1 เม็ด วันละครั้ง หรือรับประทาน 2 เม็ด วันละครั้ง", [1, 2], ["crush"], 2, "choice");
});

it("retains a warning before the first matching dose", () => {
  check("Do not crush 1 tablet; take 1 tablet daily or take 2 tablets daily", [1, 2], ["crush"], 1, "choice");
});

it("keeps both prohibited predicates on the second matching alternative", () => {
  check("Do not crush or chew 2 tablets; take 1 tablet daily or take 2 tablets daily", [1, 2], ["crush", "chew"], 2, "choice");
});

it("shares negation on the first matching dose without adding another administration", () => {
  check("Do not crush or chew 1 tablet; take 1 tablet daily or take 2 tablets daily", [1, 2], ["crush", "chew"], 1, "choice");
});

it("keeps both prohibitions with both matching doses at their own frequencies", () => {
  check("Do not crush or chew 1 tablet; take 1 tablet once daily or take 1 tablet twice daily",
    [1, 1], ["crush", "chew"], 1, "choice");
});

it("keeps the daily dose after two prohibited procedures", () => {
  check("Do not crush or chew 2 tablets; take 2 tablets daily", [2], ["crush", "chew"], 2, "single");
});

it("keeps an independent morning dose when the prohibition matches only bedtime", () => {
  check("Do not chew 2 tablets; take 1 tablet in the morning and take 2 tablets at bedtime", [1, 2], ["chew"], 2, "both");
});
