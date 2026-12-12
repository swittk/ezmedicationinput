import { expect, it } from "vitest";
import {
  AdvicePolarity, FhirPeriodUnit, RouteCode, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, projectCanonicalCourse, toFhirR5Dosages
} from "../src/index";

it.each([
  { vocabulary: "stock", routeMap: undefined },
  { vocabulary: "projected site resolver", routeMap: undefined },
  { vocabulary: "additional routes", routeMap: { "peripheral line": RouteCode["Intravenous route"] } }
])("keeps the transfer amount and assigns the support schedule to the located application with $vocabulary", ({ vocabulary, routeMap }) => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
    "rub to form foam; clean external intimate area; then rinse with clean water after use and " +
    "apply to the wound after use; use in the morning in the evening. Do not douche the vagina";
  const sites: string[] = [];
  const parsed = parseSig(source, vocabulary === "projected site resolver" ? {
    locale: "en", siteCodeResolvers: request => {
      sites.push(request.text);
      return undefined;
    }
  } : routeMap ? { locale: "en", routeMap } : { locale: "en" });
  if (vocabulary === "projected site resolver") expect(sites).toEqual(["wound"]);
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
    timeZone: "UTC", limit: 4, eventClock: { MORN: "08:00", EVE: "19:00" } };
  const range = { low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" } };
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const before = structuredClone(input), course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations).toHaveLength(1);
    const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual([
      "shake", "pour", "mix", "rub", "clean", "rinse", "apply", "douche"
    ]);
    expect(graph.primaryOwnership).toMatchObject({
      dose: { actionIndex: 1, preparation: "amount" }, administrationActionIndex: 6
    });
    expect(graph.actions[1].args[graph.primaryOwnership!.dose!.argumentIndex].quantity)
      .toEqual({ range: { low: 1, high: 2 }, unit: "mL" });
    expect(graph.actions[1].args).toContainEqual(expect.objectContaining({ role: "destination", text: "the palm" }));
    expect(graph.actions[7].polarity).toBe(AdvicePolarity.Negate);
    for (const action of graph.actions) expect(source.slice(action.span.start, action.span.end)).toBe(action.sourceText);
    const rows = projectCanonicalCourse(course).fhir;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ method: { text: "Apply" }, site: { text: "wound" },
      timing: { repeat: { when: ["MORN", "EVE"] } }, doseAndRate: [{ doseRange: range }] });
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/after use/g)).toHaveLength(2);
    expect(en.match(/rinse/gi)).toHaveLength(1);
    expect(en).toContain("Do not douche the vagina");
    expect(th).toContain("ห้ามสวนล้างช่องคลอด");
    const due = nextDueDosesDetailed(input, query);
    expect(due.map(d => new Date(d.time).toISOString())).toEqual([
      "2027-01-01T08:00:00.000Z", "2027-01-01T19:00:00.000Z",
      "2027-01-02T08:00:00.000Z", "2027-01-02T19:00:00.000Z"
    ]);
    for (const d of due) expect(d.administration.amounts?.[0].range).toMatchObject(range);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 8, unit: "mL", quantityKind: "maximum" });
    expect(input).toStrictEqual(before);
  }
});
