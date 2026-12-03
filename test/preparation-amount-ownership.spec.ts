import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse
} from "../src";

describe("selected medication amount before a mixing vehicle", () => {
  const query = {
    orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } }
  };
  it.each([
    "Mix 1 sachet in water and drink daily",
    "Mix 1 sachet in 30 mL water and drink daily",
    "Dissolve 1 sachet in 30 mL water and drink daily",
  ])("retains the medication amount apart from the vehicle: %s", source => {
    const parsed = parseSig(source), original = JSON.stringify(parsed), native = parsed.meta.canonical.course!;
    const amountRole = source.startsWith("Mix") ? AdviceArgumentRole.Theme : AdviceArgumentRole.Amount;
    for (const input of [native, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "sachet" });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph, owner = graph?.primaryOwnership?.dose;
      expect(owner).toBeDefined();
      expect(graph?.actions[owner!.actionIndex].args[owner!.argumentIndex]).toMatchObject({
        role: amountRole, quantity: { value: 1, unit: "sachet" }
      });
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 7, unit: "sachet" });
      for (const locale of ["en", "th"] as const) {
        const options = { locale, realizationMode: "normalized" as const };
        const text = formatSig(input, "long", options);
        expect(text.match(locale === "en" ? /1 sachet/gu : /1 ซอง/gu)).toHaveLength(1);
        expect(text).toBe(formatSig(native, "long", options));
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    // Current core edits use the retained native quantity owner in either wire form.
    for (const input of [JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const component = Array.isArray(input) ? input[0] : input.step[0].component[0];
      component.doseAndRate[0].doseQuantity.value = 2;
      const before = JSON.stringify(input);
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text.match(/2 sachets/gu)).toHaveLength(1);
      expect(text).not.toContain("1 sachet");
      if (source.includes("30 mL")) expect(text.match(/30 mL/gu)).toHaveLength(1);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 14, unit: "sachet" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
    const frame = parsed.meta.canonical.clauses[0].instructionGraph?.actions[0];
    expect(frame?.args).toContainEqual(expect.objectContaining({
      role: amountRole, quantity: { value: 1, unit: "sachet" },
    }));
  });

  it.each([
    { source: "Mix with 30 mL water and drink daily", water: 30 },
    { source: "Mix 5 mL water and drink", water: 5 },
    { source: "Mix with water and drink immediately", water: undefined },
  ])("does not promote the carrier or an implicit amount: $source", ({ source, water }) => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      expect(projectCanonicalCourse(course).fhir.every(row => !row.doseAndRate)).toBe(true);
      const frame = course.stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .find(action => action.predicate.lemma === "mix");
      const carrier = frame?.args.find(argument => argument.role === AdviceArgumentRole.Substance);
      expect(carrier?.conceptId).toBe("water");
      if (water === undefined) expect(carrier?.quantity).toBeUndefined();
      else expect(carrier?.quantity).toEqual({ value: water, unit: "mL" });
    }
  });

  it("keeps a prohibited mixing amount separate from the actual dose", () => {
    const parsed = parseSig("Do not mix 1 sachet in water; take 1 tablet daily");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      const doses = rows.flatMap(row => row.doseAndRate ?? []);
      expect(doses).toHaveLength(1);
      expect(doses[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    }
  });
});
