import { expect, it } from "vitest";
import {
  AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const week = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
  durationValue: 7, durationUnit: FhirPeriodUnit.Day, limit: 4,
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

function views(parsed: ReturnType<typeof parseSig>) {
  return [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir),
    structuredClone(parsed.fhirNext), structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course))];
}

it.each([
  ["Mix 1 sachet twice daily in 30 mL Monday and Tuesday and drink.", "en"],
  ["ผสมยา 1 ซอง วันละ 2 ครั้ง ใน 30 มล. วันจันทร์และวันอังคาร แล้วดื่ม", "th"]
] as const)("executes only the prepared sachet, not its measured vehicle, in %s", (source, locale) => {
  const p = parseSig(source, { locale });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of views(p)) {
    const imported = importCanonicalCourse(input);
    expect(imported.stages).toHaveLength(1);
    const members = imported.stages[0].administrations;
    expect(members).toHaveLength(1);
    const [member] = members;
    expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "sachet" } }]);
    expect(member.route?.text).toBe("by mouth");
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, dayOfWeek: ["mon", "tue"] });
    const graph = member.syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["mix", "drink"]);
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Material, quantity: { value: 30, unit: "mL" }
    }));
    expect(nextDueDoses(input, week)).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00",
      "2027-01-05T08:00:00+00:00", "2027-01-05T20:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ dosage: input, ...week })).toMatchObject({ totalUnits: 4, unit: "sachet" });
  }
});

it("retains the preparer's own quantitative material beside a separately measured oral administration", () => {
  const p = parseSig("Mix 1 sachet twice daily in 30 mL juice and give 5 mL orally daily.");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of views(p)) {
    const [member] = importCanonicalCourse(input).stages[0].administrations;
    expect(member.amounts).toMatchObject([{ quantity: { value: 5, unit: "mL" } }]);
    expect(member.route?.text).toBe("by mouth");
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 1 });
    expect(member.method?.text).toBe("Give");
    const graph = member.syntax!.instructionGraph!;
    expect(graph.actions.find(a => a.predicate.lemma === "mix")?.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Material, quantity: { value: 30, unit: "mL" }
    }));
    expect(calculateTotalUnits({ dosage: input, ...week })).toMatchObject({ totalUnits: 35, unit: "mL" });
  }
});


const providerVehicle = {
  "water and drink": {
    role: AdviceArgumentRole.Material, display: "clinic beverage mixture", code: "clinic-mixture",
    i18n: { th: "ส่วนผสมคลินิก" }
  }
};
const providerDrink = {
  drink: {
    role: AdviceArgumentRole.Substance, display: "health drink", code: "declared-drink",
    i18n: { th: "เครื่องดื่ม" }
  }
};

it.each(["", ".", "!"])("does not schedule a declared preparation vehicle at terminal punctuation %j", terminal => {
  const source = "Mix 1 sachet once daily with 30 mL water and drink" + terminal;
  for (const map of [providerVehicle, providerDrink]) {
    const parsed = parseSig(source, { instructionConceptMap: map });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const input of views(parsed)) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.method).toBeUndefined();
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      const actions = member.syntax!.instructionGraph!.actions;
      expect(actions.map(a => a.predicate.lemma)).toEqual(["mix"]);
      if (map === providerVehicle) {
        expect(actions[0].args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Material, conceptId: "clinic-mixture", text: "30 mL water and drink",
          quantity: { value: 30, unit: "mL" }
        }));
      } else {
        expect(actions[0].args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Substance, conceptId: "declared-drink", text: "drink"
        }));
        expect(actions[0].args).toContainEqual(expect.objectContaining({
          conceptId: "water", quantity: { value: 30, unit: "mL" }
        }));
      }
      expect(nextDueDoses(input, week)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...week }))
        .toThrowError(expect.objectContaining({ code: "missing-dose" }));
    }
  }
});

it.each([
  ["Mix 1 sachet once daily with 30 mL water and drink.", undefined],
  ["Mix 1 sachet once daily with 30 mL water then drink.", providerDrink]
] as const)("still executes the original independently selected Drink in %s", (source, instructionConceptMap) => {
  const parsed = parseSig(source, { instructionConceptMap });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of views(parsed)) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    const [member] = members;
    expect(member.method?.text).toBe("Drink");
    expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "sachet" } }]);
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 1 });
    expect(nextDueDoses(input, week).map(due => due.slice(0, 10))).toEqual([
      "2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07"
    ]);
    expect(calculateTotalUnits({ dosage: input, ...week })).toMatchObject({ totalUnits: 7, unit: "sachet" });
  }
});


it.each([
  ["declared whole vehicle", providerVehicle],
  ["declared conjunct", providerDrink],
] as const)("keeps a separately owned measured dose outside a closed preparation with a %s", (_, instructionConceptMap) => {
  const preparation = "Mix 1 sachet once daily with 30 mL water and drink.";
  const administration = "Take 8 tablets at 08:00.";
  for (const source of [preparation + " " + administration, administration + " " + preparation]) {
    const parsed = parseSig(source, { instructionConceptMap });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const input of views(parsed)) {
      const members = [];
      for (const stage of importCanonicalCourse(input).stages)
        for (const member of stage.administrations) members.push(member);
      const measured = members.filter(member => member.amounts?.length);
      expect(measured).toHaveLength(1);
      expect(measured[0].amounts).toMatchObject([{ quantity: { value: 8, unit: "tab" } }]);
      expect(measured[0].method?.text).toBe("Take");
      expect(members.some(member => member.syntax?.instructionGraph?.actions.some(action =>
        action.predicate.lemma === "mix" && action.args.some(arg => arg.quantity?.value === 30 &&
          arg.quantity.unit === "mL" && (arg.role === AdviceArgumentRole.Material ||
            arg.role === AdviceArgumentRole.Substance))))).toBe(true);
      const due = nextDueDoses(input, week);
      expect(due.length).toBeGreaterThan(0);
      expect(due.every(point => point.includes("T08:00:00"))).toBe(true);
    }
  }
});
