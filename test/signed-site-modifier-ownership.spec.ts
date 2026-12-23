import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function views(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)].map(value =>
    importCanonicalCourse(JSON.parse(JSON.stringify(value))).stages.flatMap(stage => stage.administrations));
}

it.each([
  ["Do not inject into the arm twice daily.", "inject", "arm"],
  ["Do not apply to the face twice daily.", "apply", "face"]
])("keeps the Site and recurrence inside the warning for %s", (source, lemma, site) => {
  for (const rows of views(source)) {
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.length ?? 0).toBe(0);
    expect(rows[0].schedule).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma }, polarity: "negate", args: [
        { role: "site", conceptId: site }, { role: "time", text: "twice daily" }
      ] }
    ]);
  }
});

it.each(["or apply", "or do not apply", "and do not apply"])(
  "keeps the daily tablet separate from Wash and Apply with %s", connector => {
    const source = "Take 1 tablet daily. Do not wash the hands after use " + connector + " to the face twice daily.";
    for (const rows of views(source)) {
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.map(amount => amount.quantity)).toMatchObject([{ value: 1, unit: "tab" }]);
      expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(rows[0].schedule?.recurrence?.activityTiming).toBeUndefined();
      const actions = rows[0].syntax?.instructionGraph?.actions;
      expect(actions).toMatchObject([
        { predicate: { lemma: "wash" }, polarity: "negate", args: [
          { role: "site", conceptId: "hands" }, { role: "activity", relation: "after", conceptId: "use" }
        ] },
        { predicate: { lemma: "apply" }, polarity: "negate", args: [
          { role: "site", conceptId: "face" }, { role: "time", text: "twice daily" }
        ] }
      ]);
      expect(actions?.[1].polaritySource === "shared").toBe(connector === "or apply");
    }
  });
