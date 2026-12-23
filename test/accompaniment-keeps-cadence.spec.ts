import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src/index";

const read = (input: string) => {
  const result = parseSig(input), dosage = result.fhir[0];
  return {
    dose: dosage.doseAndRate?.[0]?.doseQuantity?.value,
    frequency: dosage.timing?.repeat?.frequency,
    advice: dosage.additionalInstruction?.map(item => item.text),
    leftover: result.meta.leftoverText
  };
};

describe("accompaniment keeps the cadence", () => {
  it.each([
    ["1 tab with food or milk bid", "Take with food or milk", 2],
    ["1 tab with milk or food daily", "Take with milk or food", 1],
    ["1 tab with applesauce or yogurt bid", "Take with applesauce or yogurt", 2],
    ["1 tab with food and milk bid", "Take with food and milk", 2],
    ["1 tab po with milk tid", "Take with milk", 3],
    ["1 tab po with water tid", "Take with water", 3],
    ["take 1 tab by mouth with milk three times a day", "Take with milk", 3],
    ["1 tab po without milk tid", "Take without milk", 3]
  ])("keeps dose, advice and frequency in %s", (input, advice, frequency) => {
    expect(read(input)).toEqual({ dose: 1, frequency, advice: [advice], leftover: undefined });
  });

  it("keeps the route between the dose and its companion", () => {
    expect(parseSig("1 tab po with milk tid").fhir[0].route?.text).toBe("by mouth");
  });
});

it("uses the provider's Route extent without limiting its width", () => {
  const route = "via the custom oral dosing pathway";
  const result = parseSig("1 tab " + route + " with milk tid", { routeMap: { [route]: "26643006" } });
  expect(result.meta.leftoverText).toBeFalsy();
  expect(result.fhir[0].additionalInstruction?.map(a => a.text)).toEqual(["Take with milk"]);
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const row = stages[0].administrations[0];
    expect(row.route?.coding?.[0]?.code).toBe("26643006");
    expect(row.amounts?.[0]?.quantity?.value).toBe(1);
    expect(row.schedule?.recurrence?.frequency).toBe(3);
  }
});
it.each([
  ["1 tab after meals with milk tid", "Take with milk", "PC", 3],
  ["1 tab before meals with water bid", "Take with water", "AC", 2],
  ["1 tab at bedtime with milk daily", "Take with milk", "HS", 1],
  ["1 tab after meals with plenty of water tid", "Take with plenty of water", "PC", 3]
])("keeps timing, drink and cadence in %s", (input, advice, when, frequency) => {
  const result = parseSig(input), dosage = result.fhir[0];
  expect(result.meta.leftoverText).toBeUndefined();
  expect(dosage.additionalInstruction?.map(item => item.text)).toEqual([advice]);
  expect(dosage.timing?.repeat).toMatchObject({ frequency, when: [when] });
});

it.each([
  ["1 tab after meals with milk prn pain", "PC", undefined],
  ["1 tab pc with milk prn pain", "PC", undefined],
  ["1 tab at 20:00 with milk prn pain", undefined, "20:00:00"]
] as const)("keeps the selected time, companion and indication in %s", (source, event, clock) => {
  const result = parseSig(source);
  const dosage = result.fhir[0];
  expect(result.meta.leftoverText).toBeUndefined();
  expect(dosage.timing?.repeat?.when).toEqual(event ? [event] : undefined);
  expect(dosage.timing?.repeat?.timeOfDay).toEqual(clock ? [clock] : undefined);
  expect(dosage.additionalInstruction?.map(item => item.text)).toEqual(["Take with milk"]);
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const administration = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages[0].administrations[0];
    expect(administration.amounts?.[0]?.quantity?.value).toBe(1);
    expect(administration.asNeeded).toBe(true);
  }
});

it("does not turn text beyond a sentence boundary into coded accompaniment", () => {
  const result = parseSig("1 tab after meals. with milk");
  expect(result.fhir[0].additionalInstruction).toEqual([{ text: "with milk" }]);
  expect(result.fhir[0].timing?.repeat?.when).toEqual(["PC"]);
});

it.each([
  ["Take 1 tab 30 minutes before breakfast with water prn pain", ["ACM"], 30, "Take with water"],
  ["1 tab before breakfast and before dinner with water prn pain", ["ACM", "ACV"], undefined, "Take with water"],
  ["1 tab 30 minutes before breakfast without milk prn pain", ["ACM"], 30, "Take without milk"]
] as const)("keeps PRN, dose and the actual composed Time with %s", (source, when, minutes, advice) => {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeUndefined();
  expect(result.fhir[0].timing?.repeat?.when).toEqual(when);
  expect(result.fhir[0].timing?.repeat?.offset).toBe(minutes);
  expect(result.fhir[0].additionalInstruction?.map(item => item.text)).toEqual([advice]);
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const administration = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages[0].administrations[0];
    expect(administration.amounts?.[0]?.quantity?.value).toBe(1);
    expect(administration.asNeeded).toBe(true);
  }
});

it("does not bind an indication across an intervening sentence boundary", () => {
  const result = parseSig("1 tab after meals. With milk as needed for pain.");
  expect(result.fhir[0].asNeeded).not.toBe(true);
  expect(result.fhir[0].timing?.repeat?.when).toEqual(["PC"]);
});

it.each([
  ["Take 1 tablet on an empty stomach with water daily; wait 30 minutes before food",
    ["Take on an empty stomach", "Take with water"]],
  ["Take 1 tablet with water on an empty stomach daily; wait 30 minutes before food",
    ["Take with water", "Take on an empty stomach"]],
  ["Take 1 tablet daily on an empty stomach with water; wait 30 minutes before food",
    ["Take on an empty stomach", "Take with water"], 7],
  ["Take 1 tablet orally daily on an empty stomach with water; wait 30 minutes before food",
    ["Take on an empty stomach", "Take with water"], 7],
  ["รับประทาน 1 เม็ด ขณะท้องว่าง กับน้ำ วันละครั้ง",
    ["Take on an empty stomach", "Take with water"]]
] as const)("retains each selected advice on the same measured dose in %s", (input, advice, expectedSupply) => {
  const parsed = parseSig(input);
  expect(parsed.meta.leftoverText).toBeUndefined();
  const first = parsed.meta.canonical.clauses[0];
  expect(first.dose).toMatchObject({ value: 1, unit: "tab" });
  expect(first.schedule?.frequency).toBe(1);
  expect(first.additionalInstructions?.map(item => item.text)).toEqual(advice);
  const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const orderedAt = "2027-01-01T00:00:00Z";
  const query = { orderedAt, from: orderedAt, timeZone: "UTC", limit: 7 };
  for (const order of [parsed.meta.canonical.course!, clone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    clone(parsed.fhirNext), clone(toFhirR5Dosages(clone(parsed.fhirNext)))]) {
    const course = importCanonicalCourse(order), members = course.stages.flatMap(stage => stage.administrations);
    const measured = members.filter(member => member.amounts?.length);
    expect(measured.map(m => m.amounts?.[0]?.quantity)).toEqual([expect.objectContaining({ value: 1, unit: "tab" })]);
    expect(measured[0].schedule?.recurrence?.frequency).toBe(1);
    expect(measured[0].additionalInstructions?.map(item => item.text)).toEqual(advice);
    if (expectedSupply !== undefined)
      expect(calculateTotalUnits({ ...query, dosage: order, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: expectedSupply, unit: "tab" });
    if (input.includes(";")) {
      // A Wait can be a separate direction or attached to its medication.
      // It keeps its own duration and meal, never another medication dose.
      const instructions = members.flatMap(m => m.syntax?.instructionGraph?.actions ?? []);
      expect(instructions.filter(a => a.predicate.lemma === "wait")).toEqual([expect.objectContaining({
        args: [expect.objectContaining({ role: "duration", quantity: { value: 30, unit: "min" } }),
          expect.objectContaining({ role: "time", relation: "before", normalized: "C" })]
      })]);
      expect(nextDueDosesDetailed(order, query).map(d => [d.time, d.administration.amounts?.[0]?.quantity?.value]))
        .toEqual([1, 2, 3, 4, 5, 6, 7].map(day => ["2027-01-0" + day + "T09:00:00+00:00", 1]));
    }
  }
});

it("does not attach a companion across a new sentence after a selected meal-state", () => {
  const p = parseSig("Take 1 tablet on an empty stomach. With water; wait 30 minutes before food");
  expect(p.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
  expect(p.fhir[0].additionalInstruction?.map(item => item.text)).toEqual(["Take on an empty stomach"]);
});

it.each([
  ["Take 1 tablet at 8 pm with water", ["Take with water"]],
  ["Take 1 tablet at 8 pm on an empty stomach with water; wait 30 minutes before food",
    ["Take on an empty stomach", "Take with water"]],
  ["Take 1 tablet orally at 20:00 with water on an empty stomach",
    ["Take with water", "Take on an empty stomach"]]
] as const)("keeps the authored Clock, dose and independent advice in %s", (source, advice) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const order of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const first = importCanonicalCourse(JSON.parse(JSON.stringify(order))).stages[0]?.administrations[0];
    expect(first?.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(first?.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
    expect(first?.additionalInstructions?.map(item => item.text)).toEqual(advice);
  }
});

it("keeps an independent companion phrase plainly worded after a clock sentence", () => {
  const p = parseSig("Take 1 tablet at 8 pm. With water");
  expect(p.meta.leftoverText).toBeUndefined();
  expect(p.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
  expect(p.fhir[0].timing?.repeat?.timeOfDay).toEqual(["20:00:00"]);
  expect(p.fhir[0].additionalInstruction?.map(item => item.text)).toEqual(["With water"]);
});
