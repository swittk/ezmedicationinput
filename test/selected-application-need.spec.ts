import { expect, it } from "vitest";
import { AdvicePolarity, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

it.each(["wound", "scalp"])("keeps the located PRN application to the %s on both support times", site => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse with clean water after use and " +
    "apply to the " + site + " as needed; use in the morning in the evening. Do not douche the vagina";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.warnings).toEqual([]);
  const start = "2027-01-04T00:00:00Z";
  const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 4,
    eventClock: { MORN: "08:00", EVE: "18:00" }, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const course = importCanonicalCourse(input);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].asNeeded).toBe(true);
    const graph = members[0].syntax!.instructionGraph!;
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual([
      "shake", "pour", "mix", "rub", "clean", "rinse", "apply", "douche"
    ]);
    expect(graph.primaryOwnership).toMatchObject({
      dose: { actionIndex: 1, preparation: "amount" }, administrationActionIndex: 6
    });
    expect(graph.actions[1].args).toContainEqual(expect.objectContaining({ role: "destination", text: "the palm" }));
    expect(graph.actions[5].args).toContainEqual(expect.objectContaining({ role: "activity", relation: "after" }));
    const target = graph.actions[6].args[0];
    expect(target).toMatchObject({ role: "site", text: "the " + site });
    expect(source.slice(target.span!.start, target.span!.end)).toBe("the " + site);
    expect(graph.actions[7].polarity).toBe(AdvicePolarity.Negate);
    const [row] = projectCanonicalCourse(course).fhir;
    expect(row.site?.text).toBe(site);
    expect(row.doseAndRate?.[0].doseRange).toMatchObject({ low: { value: 1 }, high: { value: 2 } });
    expect(row.timing?.repeat?.when).toEqual(["MORN", "EVE"]);
    expect(row.asNeeded).toBe(true);
    const points = nextDueDosesDetailed(input, query);
    expect(points.map(point => point.time)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T18:00:00+00:00",
      "2027-01-05T08:00:00+00:00", "2027-01-05T18:00:00+00:00"]);
    expect(points.every(point => point.asNeeded)).toBe(true);
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(en.match(/as needed/gi)).toHaveLength(1);
    expect(en.match(/Do not douche/gi)).toHaveLength(1);
  }
});

it("retains a registered whole Site when the last words have another PRN reading", () => {
  const parsed = parseSig("Pour 2 mL into the palm; apply to the scalp as needed; use in the morning.", {
    locale: "en", instructionConceptMap: {
      "scalp as needed": { code: "clinic-site", role: "site", display: "Clinic Site" }
    }
  });
  const actions = parsed.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? []);
  const target = actions.find(action => action.predicate.lemma === "apply")!.args[0];
  expect(target).toMatchObject({ role: "site", text: "the scalp as needed", coding: { code: "clinic-site" } });
});

it.each([
  ["en", "Pour 2 mL into the palm; apply to the scalp as needed; use in the morning.", "scalp", "the scalp", "MORN", true],
  ["en", "Pour 2 mL into the palm; apply to the wound as needed; use in the evening.", "wound", "the wound", "EVE", true],
  ["th", "เท 2 มิลลิลิตรลงฝ่ามือ; ทาที่แผล PRN; ใช้ในตอนเย็น.", "wound", "แผล", "EVE", true],
  ["th", "เท 2 มิลลิลิตรลงฝ่ามือ; ทาที่แผล; ใช้ในตอนเช้า.", "wound", "แผล", "MORN", false],
  ["en", "Pour 2 mL into the palm; apply to the scalp; use in the morning.", "scalp", "the scalp", "MORN", false]
] as const)("keeps the prepared amount on the directly following application in %s %s",
  (locale, source, site, text, anchor, need) => {
    const parsed = parseSig(source, { locale });
    expect(parsed.warnings).toEqual([]);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const graph = members[0].syntax!.instructionGraph!;
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["pour", "apply"]);
      expect(graph.primaryOwnership).toMatchObject({
        dose: { actionIndex: 0, preparation: "amount" }, administrationActionIndex: 1
      });
      const target = graph.actions[1].args[0];
      expect(target).toMatchObject({ role: "site", text });
      expect(source.slice(target.span!.start, target.span!.end)).toBe(text);
      const [row] = projectCanonicalCourse(course).fhir;
      expect(row.site?.text).toBe(site);
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "mL" });
      expect(row.timing?.repeat?.when).toEqual([anchor]);
      expect(!!row.asNeeded).toBe(need);
    }
  });
