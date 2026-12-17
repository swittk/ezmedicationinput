import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));

it.each([
  ["Give 1 mg/kg", undefined],
  ["Give 1 mg/kg at 08:00", ["08:00:00"]],
  ["Give 1 mg/kg at 08:00/20:00", ["08:00:00", "20:00:00"]],
  ["Take 1 mg/kg at 8am/8pm", ["08:00:00", "20:00:00"]],
] as const)("keeps an authored compound Amount on its selected administration: %s", (source, clocks) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext].map(plain)) {
    const { administrations } = importCanonicalCourse(wire).stages[0];
    expect(administrations).toHaveLength(1);
    expect(administrations[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "mg/kg" });
    expect(administrations[0].schedule?.recurrence?.clocks).toEqual(clocks);
  }
});

it("keeps dimensional ranges, daily totals and prohibitions distinct", () => {
  const range = parseSig("Give .5 to 1 mg/kg at 8 a.m.");
  const total = parseSig("Give 1 mg/kg/day at 8am/8pm");
  const negative = parseSig("Do not take 1 mg/kg at 08:00");
  const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  for (const wire of [range.meta.canonical.course!, range.fhir, range.fhirNext].map(plain)) {
    const administration = importCanonicalCourse(wire).stages[0].administrations[0];
    expect(administration.amounts?.[0].range)
      .toMatchObject({ low: { value: 0.5, unit: "mg/kg" }, high: { value: 1, unit: "mg/kg" } });
    expect(administration.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
  }
  for (const wire of [total.meta.canonical.course!, total.fhir, total.fhirNext].map(plain)) {
    const quantity = importCanonicalCourse(wire).stages[0].administrations[0].amounts?.[0];
    expect(quantity?.rate?.unit).toBe("mg/kg/d");
    expect(quantity?.quantity).toBeUndefined();
  }
  for (const wire of [negative.meta.canonical.course!, negative.fhir, negative.fhirNext].map(plain))
    expect(nextDueDoses(wire, options)).toEqual([]);
});

it("keeps independent limits and sibling measured administrations in authored scope", () => {
  const limited = parseSig("Take 1–2 mg/kg at 08:00 and 20:00, maximum 1.5 mg/kg per dose, maximum 20 mg per dose");
  const sibling = parseSig("Give 1 mg/kg at 08:00/1-2mg/kg at 20:00");
  for (const wire of [limited.meta.canonical.course!, limited.fhir, limited.fhirNext].map(plain)) {
    const [dose] = importCanonicalCourse(wire).stages[0].administrations;
    expect(dose.amounts?.[0].range?.high).toMatchObject({ value: 2, unit: "mg/kg" });
    expect(dose.schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
    expect(dose.limits).toMatchObject([
      { scope: "administration", amount: { value: 1.5, unit: "mg/kg" } },
      { scope: "administration", amount: { value: 20, unit: "mg" } }
    ]);
  }
  for (const wire of [sibling.meta.canonical.course!, sibling.fhir, sibling.fhirNext].map(plain)) {
    const doses = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(doses).toHaveLength(2);
    expect(doses[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "mg/kg" });
    expect(doses[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
    expect(doses[1].amounts?.[0].range?.high).toMatchObject({ value: 2, unit: "mg/kg" });
    expect(doses[1].schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
  }
});

it("keeps a registered intervening Route separate from the dimensional Amount", () => {
  const parsed = parseSig("Infuse IV 1-2mg/kg over 8 hours");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext].map(plain)) {
    const { administrations } = importCanonicalCourse(wire).stages[0];
    expect(administrations).toHaveLength(1);
    const [dose] = administrations;
    expect(dose.route?.coding?.[0].code).toBe("47625008");
    expect(dose.amounts?.[0].range).toMatchObject({
      low: { value: 1, unit: "mg/kg" }, high: { value: 2, unit: "mg/kg" },
    });
    expect(dose.schedule?.recurrence).toMatchObject({
      count: 1, occurrenceDuration: 8, occurrenceDurationUnit: "h",
    });
  }
});

it.each([
  ["Give 0.1 mg/kg orally as a single dose", 0.1, "mg/kg"],
  ["Give 0.2 mg/kg orally as one dose", 0.2, "mg/kg"],
  ["Give 1 tablet orally as a single dose", 1, "tab"],
] as const)("retains the original Method, Route, Amount and single occurrence: %s", (source, value, unit) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext].map(plain)) {
    const { administrations } = importCanonicalCourse(wire).stages[0];
    expect(administrations).toHaveLength(1);
    const [dose] = administrations;
    expect(dose.amounts?.[0].quantity).toMatchObject({ value, unit });
    expect(dose.route?.coding?.[0].code).toBe("26643006");
    expect(dose.method?.coding?.[0].code).toBe("738990001");
    expect(dose.schedule?.recurrence?.count).toBe(1);
  }
});
