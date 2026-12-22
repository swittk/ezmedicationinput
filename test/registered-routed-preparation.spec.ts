import { expect, it } from "vitest";
import { AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const source = "Measure 2.5 mL with oral syringe, take by mouth twice daily";
const from = "2027-01-04T00:00:00Z";
const q = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 2,
  durationUnit: FhirPeriodUnit.Day, frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] },
    byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
const wires = (p: ReturnType<typeof parseSig>) => {
  const r6 = structuredClone(p.fhirNext);
  return [structuredClone(p.meta.canonical.course!), structuredClone(p.fhir), r6,
    structuredClone(toFhirR5Dosages(r6))];
};
const due = ["04", "05"].flatMap(day => ["08", "20"].map(hour => "2027-01-" + day + "T" + hour + ":00:00+00:00"));
function verify(input: ReturnType<typeof wires>[number]) {
  const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
  expect(rows).toHaveLength(1);
  const [row] = rows, actions = row.syntax?.instructionGraph?.actions ?? [];
  expect(actions.map(a => a.predicate.lemma)).toEqual(["measure", "take"]);
  expect(actions[0].args).toMatchObject([
    { role: AdviceArgumentRole.Amount, quantity: { value: 2.5, unit: "mL" } },
    { role: AdviceArgumentRole.Material, text: "oral syringe", relation: "with" },
  ]);
  expect(row.amounts?.[0].quantity).toMatchObject({ value: 2.5, unit: "mL" });
  expect(row.route?.text).toBe("by mouth");
  expect(row.schedule?.recurrence?.frequency).toBe(2);
  expect(nextDueDoses(input, q)).toEqual(due);
  expect(calculateTotalUnits({ ...q, dosage: input })).toMatchObject({ totalUnits: 10, unit: "mL", quantityKind: "scheduled" });
}

it("transfers the exact measured Amount after its real instrument and original comma", () => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of wires(p)) verify(input);
});

it.each(["en", "th"] as const)("reparses all generated %s forms with the same oral scheduled dose", locale => {
  for (const input of wires(parseSig(source))) {
    const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
    const parsed = parseSig(text, { locale });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const roundTrip of wires(parsed)) verify(roundTrip);
  }
});

it.each([
  "Measure 2.5 mL with oral syringe. Take by mouth twice daily.",
  "Measure 2.5 mL with oral syringe or take by mouth twice daily",
  "Do not measure 2.5 mL with oral syringe and take by mouth twice daily",
])("does not create a scheduled prepared dose from a separate or signed boundary: %s", input => {
  for (const row of wires(parseSig(input))) expect(nextDueDoses(row, q)).toEqual([]);
});

it("keeps an independently measured receiver instead of diverting the earlier amount", () => {
  const p = parseSig("Measure 2.5 mL with oral syringe then take 2 tablets by mouth twice daily");
  for (const input of wires(p)) {
    expect(nextDueDoses(input, q)).toEqual(due);
    expect(calculateTotalUnits({ ...q, dosage: input })).toMatchObject({ totalUnits: 8, unit: "tab" });
  }
});

it("does not split an actual longer caller-declared Material including the apparent separator", () => {
  const p = parseSig(source, { instructionConceptMap: {
    "oral syringe , take by mouth": { code: "clinic-whole", display: "Complete caller material", role: AdviceArgumentRole.Material },
  } });
  for (const input of wires(p)) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
    expect(() => calculateTotalUnits({ ...q, dosage: input })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});
