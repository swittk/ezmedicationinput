import { expect, it } from "vitest";
import {
  AdvicePolarity, calculateTotalUnits, FhirPeriodUnit, getInstructionActionLocaleAdapter, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, projectCanonicalCourse, registerInstructionActionLocaleAdapter,
  toFhirR5Dosages
} from "../src/index";

it.each([
  { time: "at bedtime", when: ["HS"], registered: false },
  { time: "in the morning in the evening.", when: ["MORN", "EVE"], registered: true }
])("keeps the already measured application when Use supplies $time", ({ time, when, registered }) => {
  const source = "Pour 2 mL into the palm; apply to the wound; use " + time;
  const stock = getInstructionActionLocaleAdapter("en");
  let calls = 0;
  if (registered) registerInstructionActionLocaleAdapter({ ...stock, applyPositiveModality(text, frame, modality) {
    calls++;
    return stock.applyPositiveModality(text, frame, modality);
  } });
  try {
    const parsed = parseSig(source, { locale: "en" });
    if (registered) expect(calls).toBeGreaterThan(0);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["pour", "apply"]);
      expect(graph.primaryOwnership).toMatchObject({
        dose: { actionIndex: 0, preparation: "amount" }, administrationActionIndex: 1
      });
      expect(graph.actions[0].args).toContainEqual(expect.objectContaining({ role: "destination", text: "the palm" }));
      expect(projectCanonicalCourse(course).fhir).toMatchObject([{
        site: { text: "wound" }, method: { text: "Apply" }, timing: { repeat: { when } },
        doseAndRate: [{ doseQuantity: { value: 2, unit: "mL" } }]
      }]);
      const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: when.length, eventClock: { MORN: "08:00", EVE: "19:00", HS: "22:00" } };
      const times = nextDueDosesDetailed(input, query).map(d => new Date(d.time).toISOString().slice(11, 16));
      expect(times).toEqual(when.map(w => query.eventClock[w as keyof typeof query.eventClock]));
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 4 * when.length, unit: "mL" });
      expect(input).toStrictEqual(before);
    }
  } finally {
    if (registered) registerInstructionActionLocaleAdapter(stock);
  }
});

it("retains the application's local Activity and the following prohibition", () => {
  const source = "Pour 1-2 mL into the palm; apply to the wound after use; " +
    "use in the morning in the evening. Do not douche the vagina";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.fhir).toMatchObject([{ site: { text: "wound" }, timing: { repeat: { when: ["MORN", "EVE"] } } }]);
  const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
  expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["pour", "apply", "douche"]);
  expect(graph.actions[2].polarity).toBe(AdvicePolarity.Negate);
  expect(parsed.fhir[0].text).toContain("after use");
});
