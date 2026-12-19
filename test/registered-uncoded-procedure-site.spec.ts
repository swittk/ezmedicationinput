import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([true, false])("preserves a registered uncoded Site without changing its treatment permission (%s)", treatmentLocus => {
  for (const coded of [false, true]) {
    const result = parseSig("Wash clinic zone then apply 1 g daily", {siteCodeMap: {
      "clinic zone": { text: "clinic region", treatmentLocus, routeHint: "6064005",
        coding: coded ? { system: "urn:clinic", code: "region", display: "clinic region" } : undefined },
    }});
    for (const input of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
      const row = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages[0].administrations[0];
      const site = row.syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "wash")?.args[0];
      expect(site).toMatchObject({role: "site", text: "clinic zone"});
      expect(site?.coding?.code).toBe(coded ? "region" : undefined);
      expect(row.amounts?.[0].quantity).toMatchObject({value: 1, unit: "g"});
      expect(row.schedule?.recurrence).toMatchObject({frequency: 1, period: 1, periodUnit: "d"});
      expect(row.target?.text).toBe(treatmentLocus ? "clinic region" : undefined);
    }
  }
});

it("keeps a following explicit application site distinct from the uncoded preparation Site", () => {
  const result = parseSig("Clean wound then apply 1 g to right elbow daily");
  for (const input of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
    const row = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages[0].administrations[0];
    const prep = row.syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "clean");
    expect(prep?.args).toMatchObject([{role: "site", text: "wound"}]);
    expect(row.target?.text).toBe("right elbow");
    expect(row.amounts?.[0].quantity).toMatchObject({value: 1, unit: "g"});
  }
});
