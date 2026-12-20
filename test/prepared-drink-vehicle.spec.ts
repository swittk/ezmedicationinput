import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

function views(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

it.each([
  ["Mix 2 sachets with 90 mL of water then drink immediately", "en", 2, 90],
  ["ผสมยา 1 ซองกับน้ำ 120 มิลลิลิตร แล้วดื่มทันที", "th", 1, 120]
] as const)("keeps the sachet dose distinct from the measured vehicle in %s", (source, locale, packets, volume) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of views(parsed)) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.amounts).toMatchObject([{ quantity: { value: packets, unit: "sachet" } }]);
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    const actions = row.syntax!.instructionGraph!.actions;
    expect(actions.map(action => action.predicate.lemma)).toEqual(["mix", "drink"]);
    expect(actions[0].args).toMatchObject([
      { role: AdviceArgumentRole.Theme, quantity: { value: packets, unit: "sachet" } },
      { role: AdviceArgumentRole.Substance, quantity: { value: volume, unit: "mL" } }
    ]);
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(["2027-01-04T00:00:00+00:00"]);
  }
});

it("binds a separately measured WITH vehicle to Mix and the prepared sachet to Drink", () => {
  for (const [source, vehicle, th] of [
    ["Mix 1 sachet twice daily with 30 mL water and drink", "water", "น้ำ"],
    ["Mix 1 sachet BID with 30 mL milk and drink", "milk", "นม"]
  ]) {
    for (const input of views(parseSig(source))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "sachet" } }]);
      expect(member.method?.text).toBe("Drink");
      const actions = member.syntax!.instructionGraph!.actions;
      expect(actions.map(a => a.predicate.lemma)).toEqual(["mix", "drink"]);
      expect(actions[0].args).toContainEqual(expect.objectContaining({
        relation: "with", conceptId: vehicle, quantity: expect.objectContaining({ value: 30, unit: "mL" })
      }));
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
        "2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 14, unit: "sachet" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(`Mix 1 sachet with 30 mL ${vehicle} and drink twice daily.`);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe(`ผสม1 ซองกับ${th} 30 มิลลิลิตร และดื่มวันละ 2 ครั้ง.`);
    }
  }
});

it("retains the complete caller-declared beverage name and its own quantity without an administration", () => {
  const parsed = parseSig("Mix 1 sachet once daily with 30 mL water and drink", {
    instructionConceptMap: { "water and drink": {
      role: AdviceArgumentRole.Material, display: "clinic beverage mixture",
      code: "clinic-mixture", i18n: { th: "ส่วนผสมคลินิก" }
    } }
  });
  for (const input of views(parsed)) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    const actions = member.syntax!.instructionGraph!.actions;
    expect(actions.map(a => a.predicate.lemma)).toEqual(["mix"]);
    expect(actions[0].args).toContainEqual(expect.objectContaining({
      role: "material", relation: "with", conceptId: "clinic-mixture", text: "30 mL water and drink",
      quantity: expect.objectContaining({ value: 30, unit: "mL" })
    }));
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Mix 1 sachet with 30 mL clinic beverage mixture once daily.");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("ผสม1 ซองกับส่วนผสมคลินิก 30 มิลลิลิตรวันละครั้ง.");
  }
});

it("does not turn a specifically declared second product into an order to drink", () => {
  const parsed = parseSig("Mix 1 sachet once daily with 30 mL water and drink", {
    instructionConceptMap: { drink: {
      role: AdviceArgumentRole.Substance, display: "health drink",
      code: "declared-drink", i18n: { th: "เครื่องดื่ม" }
    } }
  });
  for (const input of views(parsed)) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax!.instructionGraph!.actions.map(a => a.predicate.lemma)).toEqual(["mix"]);
    expect(member.method?.text).toBeUndefined();
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("health drink");
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});

it("keeps an independently measured Drink amount apart from the vehicle and the prepared sachet", () => {
  for (const input of views(parseSig("Mix 1 sachet once daily with 30 mL water and drink 10 mL twice daily"))) {
    const administrations = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(administrations.map(member => member.amounts?.[0].quantity)).toMatchObject([
      { value: 1, unit: "sachet" }, { value: 10, unit: "mL" }
    ]);
    expect(administrations.map(member => member.schedule?.recurrence?.frequency)).toEqual([1, 2]);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toThrowError(expect.objectContaining({ code: "incompatible-dose-units" }));
  }
});

it("keeps a caller-registered vehicle separate from its independently measured consuming action", () => {
  const parsed = parseSig("Mix 1 sachet once daily with 30 mL Qfoam and drink 10 mL twice daily", {
    instructionConceptMap: { qfoam: { role: AdviceArgumentRole.Substance, code: "clinic-foam", display: "Clinic foam" } }
  });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of views(parsed)) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity)).toMatchObject([
      { value: 1, unit: "sachet" }, { value: 10, unit: "mL" }
    ]);
    expect(rows.map(row => row.schedule?.recurrence?.frequency)).toEqual([1, 2]);
    expect(rows[0].syntax?.instructionGraph?.actions[0].args).toContainEqual(expect.objectContaining({
      conceptId: "clinic-foam", relation: "with", quantity: expect.objectContaining({ value: 30, unit: "mL" })
    }));
  }
});
