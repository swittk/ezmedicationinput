import { expect, it } from "vitest";
import {
  AdvicePolarity, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, projectCanonicalCourse, toFhirR5Dosages
} from "../src";

it("selects the uncoded application Site before its Activity and shares the measured dose", () => {
  const source = "Pour product 1-2 mL into the palm; mix with a small amount of water; rub to form foam; " +
    "clean external intimate area; then rinse with clean water after use and apply to the target area after use; " +
    "use in the morning in the evening. Do not douche the vagina";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.warnings).toEqual([]);
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
    limit: 2, eventClock: { MORN: "08:00", EVE: "18:00" } };
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const graph = members[0].syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["pour", "mix", "rub", "clean", "rinse", "apply", "douche"]);
    expect(graph.primaryOwnership).toMatchObject({
      dose: { actionIndex: 0, preparation: "amount" }, administrationActionIndex: 5
    });
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({ role: "destination", text: "the palm" }));
    expect(graph.actions[4].args).toContainEqual(expect.objectContaining({ role: "activity", relation: "after" }));
    const target = graph.actions[5].args[0];
    expect(target).toMatchObject({ role: "site", text: "the target area" });
    expect(source.slice(target.span!.start, target.span!.end)).toBe("the target area");
    expect(graph.actions[6].polarity).toBe(AdvicePolarity.Negate);
    const rows = projectCanonicalCourse(course).fhir;
    expect(rows).toHaveLength(1);
    expect(rows[0].site).toEqual({ text: "target area" });
    expect(rows[0].timing?.repeat?.when).toEqual(["MORN", "EVE"]);
    expect(rows[0].doseAndRate?.[0]?.doseRange).toMatchObject({
      low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" }
    });
    const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(label.match(/after use/g)).toHaveLength(2);
    expect(label.match(/target area/g)).toHaveLength(1);
    expect(nextDueDoses(input, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T18:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 4, unit: "mL", quantityKind: "maximum" });
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each(["marked spot", "selected portion"])("keeps the target %s before an independent Activity", site => {
  const parsed = parseSig("Apply 1 g to the " + site + " before use twice daily.");
  const [row] = parsed.fhir;
  expect(row.site).toEqual({ text: site });
  expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
  expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "g" });
  expect(parsed.longText).toContain("before use");
});

it("keeps a complete explicitly registered Site when its last words can form an Activity", () => {
  const whole = "target area after use";
  const parsed = parseSig("Apply 1 g to the " + whole + " BID.", {
    siteCodeMap: { [whole]: { text: whole, coding: { system: "urn:clinic", code: "clinic-region" } } }
  });
  expect(parsed.fhir[0].site).toMatchObject({ text: whole, coding: [{ system: "urn:clinic", code: "clinic-region" }] });
  expect(parsed.fhir[0].timing?.repeat).toMatchObject({ frequency: 2, periodUnit: "d" });
});
