import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const prep = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; rub to form foam; clean external intimate area; then rinse with clean water after use";
const targets = ["wound", "scalp", "arm", "neck", "leg", "hand", "face", "chest"];

it.each([3, 8])("keeps the shared Event on all %i distinct recipients without applying it to the independent timing", n => {
  const expected = targets.slice(0, n);
  const input = prep + " and " + expected.map(x => "apply to the " + x).join(" and ") +
    " after use; use in the morning in the evening. Do not douche the vagina";
  const parsed = parseSig(input, { locale: "en" });
  expect(parsed.warnings).toEqual([]);
  expect(parsed.fhir.flatMap(row => row.site?.text ? [row.site.text] : [])).toEqual(expected);
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(n + 2);
    for (let i = 1; i <= n; i++) {
      expect(members[i].schedule?.recurrence?.activityTiming).toMatchObject([
        { relation: "after", activity: { text: "use" } }
      ]);
      expect(members[i].schedule?.recurrence?.anchors).toBeUndefined();
    }
    expect(members[n + 1].schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
    expect(members[n + 1].schedule?.recurrence?.activityTiming).toBeUndefined();
  }
});

it.each([2, 4, 8])("keeps the separate unqualified support command after %i timed recipients", n => {
  const expected = targets.slice(0, n);
  const input = prep + " and " + expected.map(x => "apply to the " + x).join(" and ") +
    " after use; use. Do not douche the vagina";
  const parsed = parseSig(input, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeUndefined();
  expect(parsed.warnings).toEqual([]);
  expect(parsed.fhir.flatMap(row => row.site?.text ? [row.site.text] : [])).toEqual(expected);
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(n + 2);
    for (let i = 1; i <= n; i++) {
      expect(members[i].schedule?.recurrence?.activityTiming).toMatchObject([
        { relation: "after", activity: { text: "use" } }
      ]);
      expect(members[i].asNeeded).toBeFalsy();
    }
    expect(members[n + 1].schedule).toBeUndefined();
    expect(members[n + 1].amounts?.length ?? 0).toBe(0);
    expect(members[n + 1].asNeeded).toBeFalsy();
  }
  expect(parsed.longText).toContain("Use the medication. Do not douche the vagina.");
});

it("retains the one preparation range and the signed warning around independently timed applications", () => {
  const input = prep + " and apply to the wound and apply to the scalp after use; " +
    "use in the morning in the evening. Do not douche the vagina";
  const parsed = parseSig(input, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const [prepared, wound, scalp, support] =
      importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(prepared.amounts).toMatchObject([{ range: { low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" } } }]);
    expect(prepared.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma))
      .toEqual(["shake", "pour", "mix", "rub", "clean", "rinse"]);
    expect([wound.target?.text, scalp.target?.text]).toEqual(["wound", "scalp"]);
    for (const member of [wound, scalp]) {
      expect(member.amounts).toBeUndefined();
      expect(member.schedule?.recurrence?.activityTiming)
        .toMatchObject([{ relation: "after", activity: { text: "use" } }]);
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
    }
    expect(support.amounts).toBeUndefined();
    expect(support.schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
    expect(support.schedule?.recurrence?.activityTiming).toBeUndefined();
    expect(support.syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "douche" }, polarity: "negate" }
    ]);
  }
});
