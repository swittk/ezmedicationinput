import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day };
const use = "Shake well. Pour 2 mL into the palm. Rub hands together, then apply to the wound twice daily ";
const drink = "Dissolve 1 tablet in water, then drink twice daily ";

it.each([
  [use + "if needed.", true, 2, "mL", ["shake", "pour", "rub", "apply"]],
  [use + "for 3 days.", false, 2, "mL", ["shake", "pour", "rub", "apply"]],
  [drink + "as needed.", true, 1, "tab", ["dissolve", "drink"]],
  [drink + "for 3 days.", false, 1, "tab", ["dissolve", "drink"]],
  ["ละลายยา 1 เม็ดในน้ำ แล้วดื่มวันละ 2 ครั้ง เมื่อมีอาการ", true, 1, "tab", ["dissolve", "drink"]],
  ["ละลายยา 1 เม็ดในน้ำ แล้วดื่มวันละ 2 ครั้ง นาน 3 วัน", false, 1, "tab", ["dissolve", "drink"]]
] as const)("retains the selected modifier and preparation in %s", (source, optional, value, unit, actions) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value, unit });
    expect(row.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(actions);
    expect(Boolean(row.asNeeded)).toBe(optional);
    const repeat = row.schedule?.recurrence;
    expect(repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    if (optional) expect(repeat?.courseLength).toBeUndefined();
    else {
      const duration = repeat?.courseLength;
      expect(duration?.value).toBe(3);
      expect(duration?.code ?? duration?.unit).toBe("d");
      expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits: 6 * value, unit });
      expect(nextDueDoses(dosage, { ...week, limit: 7 })).toHaveLength(6);
    }
  }
});
