import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

function checkLaterDose(source: string, verbs: string[]) {
  const p = parseSig(source);
  const timing = {
    orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } }
  };
  for (const dosage of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const before = structuredClone(dosage);
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(stage => stage.administrations.length)).toEqual([1, 1]);
    const rows = stages.map(stage => stage.administrations[0]);
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    const lengths = rows.map(row => row.schedule?.recurrence?.courseLength);
    if (dosage === p.meta.canonical.course) {
      expect(lengths).toMatchObject([{ value: 3, unit: "d" }, { value: 4, unit: "d" }]);
    } else {
      expect(lengths).toMatchObject([3, 4].map(value => ({
        value, unit: "days", system: "http://unitsofmeasure.org", code: "d"
      })));
    }
    const warnings = rows.map(row => (row.syntax?.instructionGraph?.actions ?? [])
      .filter(a => a.polarity === "negate"));
    expect(warnings.map(list => list.map(a => a.predicate.lemma))).toEqual([[], verbs]);
    expect(warnings[1][verbs.length - 1].args[0]).toMatchObject({
      role: "amount", quantity: { value: 2, unit: "tab" }
    });
    expect(nextDueDoses(dosage, { ...timing, limit: 8 })).toEqual(
      [1, 2, 3, 4, 5, 6, 7].map(day => `2027-01-0${day}T08:00:00+00:00`));
    expect(calculateTotalUnits({ dosage, ...timing, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 11, unit: "tab", quantityKind: "scheduled" });
    expect(dosage).toEqual(before);
  }
}

it("keeps the measured warning off the earlier one-tablet phase", () => {
  checkLaterDose("Take 1 tablet daily for 3 days then take 2 tablets daily for 4 days; do not crush 2 tablets", ["crush"]);
});

it("keeps the Thai prohibition on the two-tablet phase", () => {
  checkLaterDose("รับประทาน 1 เม็ด วันละครั้ง 3 วัน จากนั้นรับประทาน 2 เม็ด วันละครั้ง 4 วัน; ห้ามบด 2 เม็ด", ["crush"]);
});

it("keeps both shared negative predicates on the later phase", () => {
  checkLaterDose("Take 1 tablet daily for 3 days then take 2 tablets daily for 4 days; do not crush or chew 2 tablets", ["crush", "chew"]);
});
