import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

it.each([
  ["wash hands", "wash", "site", "hands"],
  ["wait 5 minutes", "wait", "duration", "5 minutes"],
  ["do not take 1 tablet", "take", "amount", "1 tablet"],
  ["rinse with water", "rinse", "substance", "water"]
])("limits the first measurement to %s before a second guarded dose", (text, lemma, role, argument) => {
  const source = "If pulse < 60, " + text + " and if SBP > 160, take 2 tablets at bedtime";
  const parsed = parseSig(source, { locale: "en" });
  const first = parsed.meta.canonical.clauses[0];
  expect(first.instructionScopes).toMatchObject([{ kind: "if", target: {
    start: source.indexOf(text), end: source.indexOf(" and if") } }]);
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(members).toHaveLength(1);
    const [dose] = members;
    const graph = dose.syntax!.instructionGraph!;
    expect(graph.actions).toMatchObject([
      { predicate: { lemma }, args: [{ role, text: argument }] },
      { predicate: { lemma: "take" } }
    ]);
    expect(graph.connectorSpans).toMatchObject([{ coordination: "conjunction",
      actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } }]);
    if (role === "amount") expect(graph.actions[0].polarity).toBe("negate");
    expect(graph.relations).toMatchObject([{ kind: "if", toActionIndex: 0, condition: {
      measurement: { name: "pulse", operation: "lt", value: 60 } } }]);
    expect(dose.amounts).toMatchObject([{ quantity: { value: 2, unit: "tab" } }]);
    expect(dose.predicate).toMatchObject({ name: "sbp", operation: "gt", value: 160 });
    expect(dose.choice).toBeUndefined();
    const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(label).toContain("pulse < 60");
    expect(label).toContain("2 tablets");
    expect(label).toContain("SBP > 160");
    expect(label).toContain(" and ");
    expect(label).not.toContain("then");
    for (const [pulse, sbp] of [[59, 160], [60, 161], [59, 161], [61, 159]]) {
      const start = "2027-01-04T00:00:00Z";
      const query = { orderedAt: start, from: start, eventClock: { HS: "22:00" }, limit: 1, timeZone: "UTC",
        evaluateCondition: (predicate: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(predicate, { pulse, sbp }) };
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: sbp > 160 ? 2 : 0, unit: "tab" });
      expect(nextDueDoses(input, query)).toEqual(sbp > 160 ? ["2027-01-04T22:00:00+00:00"] : []);
    }
  }
});

it.each([
  ["hold", true],
  ["skip the morning dose", false],
  ["do not take 1 tablet", false]
] as const)("selects the actual withholding target in %s before a separate condition", (warning, blocks) => {
  const result = parseSig("If pulse < 60, " + warning + " and if SBP > 160, take 2 tablets at bedtime");
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(members).toHaveLength(1);
    for (const [pulse, sbp] of [[59, 161], [60, 161], [61, 160]]) {
      const start = "2027-01-04T00:00:00Z";
      const query = { orderedAt: start, from: start, eventClock: { HS: "22:00" }, limit: 1, timeZone: "UTC",
        evaluateCondition: (predicate: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(predicate, { pulse, sbp }) };
      const eligible = sbp > 160 && !(blocks && pulse < 60);
      expect(nextDueDoses(input, query)).toEqual(eligible ? ["2027-01-04T22:00:00+00:00"] : []);
      const supply = () => calculateTotalUnits({ ...query, dosage: input, durationValue: 1,
        durationUnit: FhirPeriodUnit.Day });
      if (warning === "skip the morning dose") {
        // Bedtime has no inherent clock. Keep an unresolved morning
        // target for supply review even though the next dose is visible.
        expect(members[0].conditionAllocationUnresolved).toBe(true);
        expect(members[0].conditionTarget?.when).toContain("MORN");
        if (pulse < 60) {
          expect(supply).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
          continue;
        }
      }
      expect(supply()).toMatchObject({ totalUnits: eligible ? 2 : 0, unit: "tab" });
    }
  }
});

it.each(["If pulse < 60", "If dizzy"])("resolves the exact event of a quantified warning under %s", lead => {
  const source = lead + ", do not take 1 tablet at bedtime and if SBP > 160, take 1 tablet at 22:00";
  const parsed = parseSig(source, { locale: "en" });
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const before = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[0].conditionTarget).toMatchObject({
      dose: { value: 1, unit: "tab" }, when: ["HS"], allocationUnresolved: true
    });
    for (const [bedtime, pulse, sbp, expected] of [
      ["22:00", 59, 161, 0], ["22:00", 60, 161, 1], ["22:00", 60, 160, 0],
      ["23:00", 59, 161, 1], ["22:00", 59, 161, 0]
    ] as const) {
      const options = {
        orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
        eventClock: { HS: bedtime }, durationValue: 1, durationUnit: FhirPeriodUnit.Day, limit: 1,
        evaluateCondition: (c: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(c, { pulse, sbp, dizziness: pulse < 60, dizzy: pulse < 60 })
      };
      expect(nextDueDoses(input, options)).toHaveLength(expected);
      expect(calculateTotalUnits({ ...options, dosage: input }).totalUnits).toBe(expected);
    }
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each([
  { warning: "1 g", dose: "1000 mg", units: 1000, held: true },
  { warning: "500 mg", dose: "0.5 g", units: 0.5, held: true },
  { warning: "1 g", dose: "500 mg", units: 500, held: false },
  { warning: "1 mg", dose: "1 tablet", units: 1, held: undefined }
])("compares the authored bedtime warning $warning with $dose", ({ warning, dose, units, held }) => {
  const source = "If pulse < 60, do not take " + warning + " at bedtime and if SBP > 160, take " + dose + " at 22:00";
  const parsed = parseSig(source, { locale: "en" });
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    for (const pulse of [59, 60]) {
      const options = {
        orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
        eventClock: { HS: "22:00" }, durationValue: 1, durationUnit: FhirPeriodUnit.Day, limit: 1,
        evaluateCondition: (c: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(c, { pulse, sbp: 161 })
      };
      const supply = () => calculateTotalUnits({ ...options, dosage: input });
      if (pulse < 60 && held === undefined) {
        // The instruction supplies no conversion from tablet count to mass.
        expect(supply).toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
        continue;
      }
      const stopped = pulse < 60 && held;
      expect(nextDueDoses(input, options)).toHaveLength(stopped ? 0 : 1);
      expect(supply().totalUnits).toBe(stopped ? 0 : units);
    }
  }
});

it.each(["If pulse < 60", "If dizzy"])("keeps the disjoint two-tablet administration executable under %s", lead => {
  const source = lead + ", do not take 1 tablet at bedtime and if SBP > 160, take 2 tablets at bedtime";
  const parsed = parseSig(source, { locale: "en" });
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const member = importCanonicalCourse(view).stages[0].administrations[0];
    // The incompatible warning remains on its own Action. It cannot
    // allocate any of the two-tablet administration to the one-tablet target.
    const graph = member.syntax!.instructionGraph!;
    expect(graph.actions[0]).toMatchObject({ polarity: "negate", predicate: { lemma: "take" },
      args: expect.arrayContaining([
        expect.objectContaining({ role: "time", normalized: "HS" }),
        expect.objectContaining({ role: "amount", quantity: { unit: "tab", value: 1 } })
      ])
    });
    expect(graph.relations).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "if", toActionIndex: 0,
        condition: expect.objectContaining({ text: lead.slice(3) }) })
    ]));
    expect(graph.connectorSpans).toMatchObject([{ coordination: "conjunction",
      actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } }]);
    expect(member.predicate).toMatchObject({ name: "sbp", operation: "gt", value: 160 });
    expect(member.conditionAllocationUnresolved).toBeFalsy();
    expect(member.amounts![0].quantity).toMatchObject({ unit: "tab", value: 2 });
    for (const [sbp, due] of [[161, 1], [160, 0]] as const) {
      const options = {
        orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
        eventClock: { HS: "22:00" }, durationValue: 1, durationUnit: FhirPeriodUnit.Day, limit: 1,
        evaluateCondition: (c: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(c, { pulse: 59, sbp, dizziness: true, dizzy: true })
      };
      expect(nextDueDoses(view, options)).toHaveLength(due);
      expect(calculateTotalUnits({ ...options, dosage: view }).totalUnits).toBe(2 * due);
    }
  }
});
