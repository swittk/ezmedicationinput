import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

it.each([
  { source: "Use 1 mL morning and evening, shake before use, pour into the palm, then wash the face and rinse with water.",
    qty: 1, unitTotal: 14, clocks: ["07:15", "19:30"], verbs: ["shake", "pour", "wash", "rinse"] },
  { source: "Apply 2 mL in the morning and at bedtime, shake before use, pour into the palm, then wash the face and rinse with water.",
    qty: 2, unitTotal: 28, clocks: ["07:15", "21:45"], verbs: ["shake", "pour", "wash", "rinse"] },
  { source: "ใช้ 2 มล. เช้าเย็น, เขย่าขวดก่อนใช้, เทลงฝ่ามือ, ล้างมือและล้างหน้า.",
    qty: 2, unitTotal: 28, clocks: ["07:15", "19:30"], verbs: ["shake", "pour", "wash", "wash"] }
])("keeps the preparation Activity on the measured course in $source", ({ source, qty, unitTotal, clocks, verbs }) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  const from = "2027-01-04T00:00:00Z";
  const week = { from, orderedAt: from, timeZone: "UTC", limit: 14, durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "07:15", EVE: "19:30", HS: "21:45" } };
  for (const data of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const dosage = JSON.parse(JSON.stringify(data));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const row = stages[0].administrations[0], actions = row.syntax!.instructionGraph!.actions;
    expect(actions.map(f => f.predicate.lemma)).toEqual(verbs);
    expect(actions[0].args).toEqual(expect.arrayContaining([expect.objectContaining({ role: "activity", relation: "before" })]));
    expect(actions[1].args).toEqual(expect.arrayContaining([expect.objectContaining({ role: "destination" })]));
    expect(actions[2].args).toEqual(expect.arrayContaining([expect.objectContaining({ role: "site" })]));
    expect(row.amounts?.[0].quantity).toMatchObject({ value: qty, unit: "mL" });
    const due = nextDueDosesDetailed(dosage, week);
    expect(due).toHaveLength(14);
    for (let i = 0; i < 14; i++)
      expect(due[i].time.slice(0, 16)).toBe("2027-01-" + ("0" + (4 + Math.floor(i / 2))).slice(-2) + "T" + clocks[i % 2]);
    expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(unitTotal);
  }
});

it("keeps an independently measured bedtime medication outside the preceding preparation", () => {
  const p = parseSig("Use 1 mL morning and evening. Shake before use. Take 1 tablet at bedtime.");
  for (const data of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(data)));
    const amounts: string[] = [];
    for (const stage of stages) for (const row of stage.administrations)
      for (const amount of row.amounts ?? []) if (amount.quantity?.unit) amounts.push(amount.quantity.unit);
    expect(amounts).toEqual(["mL", "tab"]);
  }
});

it.each([
  ["Use 1 mL morning and evening.", 1],
  ["Take 2 mL morning and evening.", 2],
  ["Use 1 tablet morning and evening.", 1]
] as const)("keeps both selected times on one measured administration in %s", (source, amount) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const from = "2027-01-04T00:00:00Z";
  const week = { from, orderedAt: from, timeZone: "UTC", limit: 14, durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "07:15", EVE: "19:30" } };
  for (const data of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const dosage = structuredClone(data);
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity.value).toBe(amount);
    expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(amount * 14);
    const due = nextDueDosesDetailed(dosage, week);
    expect(due).toHaveLength(14);
    expect(due.slice(0, 2).map(d => d.time.slice(0, 16))).toEqual(["2027-01-04T07:15", "2027-01-04T19:30"]);
  }
});

it.each(["Use 1 mL morning or evening.", "Use 1 tablet morning or evening."])(
  "requires a choice between measured event alternatives in %s", source => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    const from = "2027-01-04T00:00:00Z";
    const query = { from, orderedAt: from, timeZone: "UTC", limit: 2, eventClock: { MORN: "07:15", EVE: "19:30" } };
    for (const data of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const dosage = structuredClone(data);
      expect(() => nextDueDosesDetailed(dosage, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    }
  }
);

it("keeps a following daily tablet separate from two measured liquid times", () => {
  const parsed = parseSig("Use 1 mL morning and evening. Take 1 tablet daily.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const data of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const members = importCanonicalCourse(structuredClone(data)).stages.flatMap(stage => stage.administrations);
    expect(members.map(m => m.amounts?.[0].quantity)).toMatchObject([{ value: 1, unit: "mL" }, { value: 1, unit: "tab" }]);
    expect(members.map(m => m.schedule?.recurrence?.anchors)).toEqual([["MORN", "EVE"], undefined]);
    expect(members[1].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  }
});
