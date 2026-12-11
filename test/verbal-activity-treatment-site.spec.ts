import { expect, it } from "vitest";
import { formatSig, parseSig, toFhirR5Dosages } from "../src";

it("keeps the wound with Apply and the sole after-use instruction with Rinse", () => {
  const result = parseSig("Rinse with clean water after use and apply to the wound.", { locale: "en" });
  const clauses = result.meta.canonical.clauses;
  expect(clauses).toHaveLength(1);
  const [clause] = clauses;
  expect(clause.method).toMatchObject({ text: "Apply", coding: { code: "738991002" } });
  expect(clause.site).toMatchObject({ text: "wound", range: { start: 50, end: 55 } });
  expect(clause.schedule?.activityTiming).toBeUndefined();
  expect(clause.instructionGraph?.actions).toMatchObject([{
    predicate: { lemma: "rinse" },
    args: [
      { role: "substance", relation: "with", conceptId: "clean_water" },
      { role: "activity", relation: "after", conceptId: "use", span: { start: 29, end: 32 } }
    ]
  }]);
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Rinse with clean water after use and apply the medication to the wound.");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("ล้างด้วยน้ำสะอาดหลังใช้ และทาบริเวณแผล.");
  }
});

it("keeps a shared temporal relation on two genuine Activity nouns", () => {
  const source = "Rinse after use and application.";
  const result = parseSig(source, { locale: "en" });
  const [clause] = result.meta.canonical.clauses;
  expect(clause.method).toBeUndefined();
  expect(clause.site).toBeUndefined();
  expect(clause.instructionGraph?.actions).toMatchObject([{
    predicate: { lemma: "rinse" },
    args: [{ role: "activity", text: "use and application", relation: "after" }]
  }]);
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(source);
  }
});

it("retains the second explicit after-use expression and the disjunction on Apply", () => {
  const result = parseSig("Rinse with clean water after use or apply to the wound after use.", { locale: "en" });
  const [clause] = result.meta.canonical.clauses;
  expect(clause.method).toMatchObject({ text: "Apply", coding: { code: "738991002" } });
  expect(clause.site?.text).toBe("wound");
  expect(clause.schedule?.activityTiming).toMatchObject([{ relation: "after", activity: { text: "use" } }]);
  expect(clause.instructionGraph?.actions[0].args[1]).toMatchObject({ role: "activity", relation: "after", conceptId: "use" });
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Rinse with clean water after use or apply the medication after use to the wound.");
  }
});
