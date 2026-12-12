import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const beginning = "Pour 1 mL into the palm, rub hands together, then apply ";
const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2 };
const sameHand = {
  siteCodeMap: {
    hands: { text: "hands", coding: { system: "urn:clinic", code: "H", display: "Hands" } },
    receiver: {
      text: "receiver", coding: { system: "urn:clinic", code: "H", display: "Hands" }, treatmentLocus: true as const
    }
  }
};

function inputs(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
}

it("leaves anaphoric and same-coded recipients without a borrowed preparation amount", () => {
  for (const parsed of [
    parseSig(beginning + "to the same area twice daily."),
    parseSig(beginning + "to the same site twice daily."),
    parseSig(beginning + "to the receiver twice daily.", sameHand),
    parseSig(beginning + "to the recipient site twice daily.", {
      siteCodeMap: { "recipient site": { text: "recipient site", coding: { code: "85562004", display: "Hand" }, treatmentLocus: true } }
    })
  ]) {
    for (const input of inputs(parsed)) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "mL" } }]);
      expect(members[1].amounts ?? []).toHaveLength(0);
      expect(nextDueDoses(input, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  }
});

it("keeps explicit application doses at the same site and a distinct treatment recipient", () => {
  for (const [parsed, totalUnits, unit] of [
    [parseSig(beginning + "2 g to the same area twice daily."), 28, "g"],
    [parseSig(beginning + "2 g to the receiver twice daily.", sameHand), 28, "g"],
    [parseSig(beginning + "to the lesion twice daily."), 14, "mL"],
    [parseSig(beginning + "to the wound twice daily."), 14, "mL"]
  ] as const) {
    for (const input of inputs(parsed)) {
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits, unit, quantityKind: "scheduled" });
    }
  }
});

it.each(["arm", "left arm", "face"])("uses the explicitly governed %s as the distinct application Site", target => {
  const parsed = parseSig(beginning + "to the " + target + " twice daily.");
  for (const input of inputs(parsed)) {
    const members = [];
    for (const stage of importCanonicalCourse(input).stages) members.push(...stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].syntax?.site?.text).toBe(target);
    expect(members[0].syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["pour", "rub", "apply"]);
    expect(members[0].syntax?.instructionGraph?.actions[1].args[0]).toMatchObject({ role: "site", text: "hands" });
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 14, unit: "mL", quantityKind: "scheduled" });
  }
});
