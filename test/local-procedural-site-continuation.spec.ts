import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function freshReadings(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext].map(
    input => importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages[0].administrations[0]);
}

it.each([
  ["Clean wound and dry then apply 1 g daily", "wound", "wound", ["clean", "dry"]],
  ["Clean wound and pat dry. Apply 1 g daily", "wound", "wound", ["clean", "dry"]],
  ["Clean hands and dry then apply 1 g daily", "hands", undefined, ["clean", "dry"]],
  ["Clean wound and dry then apply 1 g to right elbow daily", "wound", "right elbow", ["clean", "dry"]],
  ["Clean wound and dry and rinse then apply 1 g daily", "wound", "wound", ["clean", "dry", "rinse"]],
  ["ล้างแผลและซับให้แห้ง แล้วทา 1 กรัม วันละครั้ง", "แผล", "wound", ["wash", "dry"]],
] as const)("retains original preparation Actions and the independent 1 g dose: %s", (source, site, target, actions) => {
  for (const member of freshReadings(parseSig(source))) {
    const graph = member.syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(actions);
    expect(graph?.actions[0].args).toMatchObject([{ role: "site", text: site }]);
    expect(member.target?.text).toBe(target);
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  }
  if (source === "Clean wound and pat dry. Apply 1 g daily") {
    const original = parseSig(source);
    for (const locale of ["en", "th"] as const) {
      const text = formatSig(structuredClone(original.fhirNext), "long", { locale, realizationMode: "normalized" });
      const fresh = parseSig(text, { locale });
      for (const member of freshReadings(fresh)) expect(member.target?.text).toBe("wound");
      expect(calculateTotalUnits({ dosage: structuredClone(fresh.fhirNext), orderedAt: "2027-01-01T00:00:00Z",
        from: "2027-01-01T00:00:00Z", durationValue: 7, durationUnit: "d", timeZone: "UTC" }).totalUnits).toBe(7);
    }
  }
});

it("a completed preparation conjunct alone does not manufacture a medication dose", () => {
  for (const member of freshReadings(parseSig("Clean wound and dry."))) {
    expect(member.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["clean", "dry"]);
    expect(member.target).toBeUndefined();
    expect(member.amounts?.length ?? 0).toBe(0);
  }
});

it.each([false, true])("requires an affirmative provider treatment locus to share it (%s)", treatmentLocus => {
  const options = { siteCodeMap: { "clinic zone": { text: "clinic region", treatmentLocus, routeHint: "6064005" } } };
  for (const [source, required] of [
    ["Clean clinic zone and dry then apply 1 g daily", true],
    ["Clean clinic zone and pat dry. Apply 1 g daily.", true],
    ["Clean clinic zone or pat dry. Apply 1 g daily.", false]
  ] as const) for (const member of freshReadings(parseSig(source, options))) {
    expect(member.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["clean", "dry"]);
    expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([{ role: "site", text: "clinic zone" }]);
    expect(member.target?.text).toBe(treatmentLocus && required ? "clinic region" : undefined);
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
  }
});
