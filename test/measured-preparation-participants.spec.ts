import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";
import { AdviceArgumentRole, type ParseOptions } from "../src/types";

function representations(source: string, options?: ParseOptions) {
  const parsed = parseSig(source, options);
  expect(parsed.meta.leftoverText).toBeUndefined();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext].map(v => JSON.parse(JSON.stringify(v)));
}

it.each([
  [true, "Dissolve 1 tablet under the tongue with milk. Take 2 capsules daily."],
  [false, "Dissolve 1 tablet under the tongue. Take 2 capsules daily with milk."]
] as const)("keeps milk on its actual preparation or later administration (%s)", (early, source) => {
  for (const input of representations(source)) {
    const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(members).toHaveLength(2);
    const [first, second] = members;
    expect(first.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(first.siteSpatialRelation?.targetCoding?.code).toBe("21974007");
    expect(first.route).toBeUndefined();
    expect(first.schedule?.recurrence).toBeUndefined();
    expect(second.amounts).toMatchObject([{ quantity: { value: 2, unit: "cap" } }]);
    expect(second.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(second.siteSpatialRelation).toBeUndefined();
    expect(second.route?.coding?.[0]?.code).toBe("26643006");
    const firstActions = first.syntax!.instructionGraph!.actions;
    expect(firstActions).toHaveLength(1);
    expect(firstActions[0].args.some(a => a.role === AdviceArgumentRole.Material && a.text === "milk")).toBe(early);
    expect(second.additionalInstructions?.some(a => a.text?.includes("milk")) ?? false).toBe(!early);
  }
});

it.each([
  ["", "Take 2 capsules", 2, "cap"],
  [" under the tongue", "Take 1 tablet", 1, "tab"]
] as const)("does not fuse another overt medication without a product reference (%s)", (site, later, n, unit) => {
  for (const input of representations("Dissolve 1 tablet" + site + " with milk. " + later + " daily.")) {
    const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(members).toHaveLength(2);
    expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(members[1].amounts).toMatchObject([{ quantity: { value: n, unit } }]);
    expect(members[1].siteSpatialRelation).toBeUndefined();
    expect(members[1].route?.coding?.[0]?.code).toBe("26643006");
    expect(members[1].syntax?.instructionGraph?.actions.some(a => a.predicate.lemma === "dissolve") ?? false).toBe(false);
  }
});

it.each([
  ["then drink it each morning", 1, "tab", 1],
  ["then drink 2 mL twice daily", 2, "mL", 2]
] as const)("preserves an actual prepared-product use: %s", (right, n, unit, count) => {
  for (const input of representations("Dissolve 1 tablet in water " + right + ".")) {
    const members = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts).toMatchObject([{ quantity: { value: n, unit } }]);
    if (count === 1) {
      const from = "2027-01-04T00:00:00Z";
      expect(nextDueDoses(input, { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00" }, limit: 2 }))
        .toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
    } else expect(members[0].schedule?.recurrence?.frequency).toBe(count);
    expect(members[0].syntax?.instructionGraph?.actions[0].args).toContainEqual(expect.objectContaining({ quantity: expect.objectContaining({ value: 1, unit: "tab" }) }));
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("drink");
  }
});

it.each([["clinic-berry", "Clinic berry"], ["revised-fluid", "Revised fluid"]])(
  "uses provider material %s and keeps the preparation's recurrence local", (code, display) => {
    const opts = { instructionConceptMap: { qberry: { role: AdviceArgumentRole.Material, code, display } } };
    for (const input of representations("Dissolve 1 tablet under the tongue with Qberry twice daily.", opts)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.siteSpatialRelation?.targetCoding?.code).toBe("21974007");
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, periodUnit: "d" });
      expect(member.syntax!.instructionGraph!.actions[0].args).toContainEqual(expect.objectContaining({
        role: "material", relation: "with", text: "Qberry", conceptId: code
      }));
    }
  });
