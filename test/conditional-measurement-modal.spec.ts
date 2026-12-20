import { expect, it } from "vitest";
import {
  AdviceModality, getMedicationInstructionAction, importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages
} from "../src/index";

it.each([
  { source: "If SBP > 160 may take before dinner twice daily.", locale: "en", value: 160, operation: "gt" },
  { source: "If SBP greater than or equal to 160 mmHg you may take before dinner twice daily.",
    locale: "en", value: 160, operation: "ge", unit: "mmHg" },
  { source: "ถ้าความดันตัวบนมากกว่า 160 อาจกิน ก่อนอาหารเย็น วันละครั้ง.",
    locale: "th", value: 160, operation: "gt" }
])("keeps an actual measurement as conditional advice without fabricating Amount or Timing: $source", fixture => {
  const result = parseSig(fixture.source, { locale: fixture.locale });
  expect(result.meta.leftoverText).toBeFalsy();
  for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(raw)));
    const { fhir } = projectCanonicalCourse(course);
    expect(fhir).toHaveLength(1);
    expect(fhir[0].timing).toBeUndefined();
    expect(fhir[0].doseAndRate).toBeUndefined();
    const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.actions[0]).toMatchObject({ predicate: { lemma: "take" }, modality: AdviceModality.May });
    expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if",
      condition: expect.objectContaining({ measurement: expect.objectContaining({ kind: "measurement",
        name: "sbp", operation: fixture.operation, value: fixture.value,
        ...(fixture.unit ? { unit: fixture.unit } : {}) }) }) }));
  }
});

it.each([true, false])("retains the actual measurement and finding together (measurement first: %s)", first => {
  const result = parseSig(`If ${first ? "SBP > 160 and nausea" : "nausea and SBP > 160"} may take before dinner twice daily.`);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(raw)));
    const { fhir } = projectCanonicalCourse(course);
    const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
    expect(fhir).toHaveLength(1);
    expect(fhir[0].timing).toBeUndefined();
    expect(fhir[0].doseAndRate).toBeUndefined();
    expect(graph?.actions[0].modality).toBe(AdviceModality.May);
    const measurement = expect.objectContaining({ measurement: expect.objectContaining({
      kind: "measurement", name: "sbp", operation: "gt", value: 160 }) });
    const finding = expect.objectContaining({ text: "nausea",
      coding: expect.objectContaining({ code: "422587007" }) });
    expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if",
      condition: expect.objectContaining({ operator: "all",
        operands: first ? [measurement, finding] : [finding, measurement] }) }));
  }
});

it("keeps the named threshold distinct from the actual Amount and cadence", () => {
  const source = "If SBP > 160 you may take 1 tablet before dinner twice daily.";
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(raw)));
    const { fhir } = projectCanonicalCourse(course);
    expect(fhir).toHaveLength(1);
    expect(fhir[0]).toMatchObject({ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 2, when: ["ACV"] } } });
    const row = course.stages[0].administrations[0];
    expect(row.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160 });
    expect(row.syntax?.instructionGraph?.actions[0].modality).toBe(AdviceModality.May);
  }
});

const clinicdose = { ...getMedicationInstructionAction("take")!, code: "clinicdose",
  aliases: ["clinicdose"], display: "Clinic dose", administrationMethod: { system: "urn:clinic", code: "clinic-dose" } };

it.each([
  { source: "If SBP > 160 may take 1 tablet before dinner twice daily.", lemma: "take", locale: "en", frequency: 2 },
  { source: "May take 1 tablet before dinner twice daily if SBP > 160.", lemma: "take", locale: "en", frequency: 2 },
  { source: "If SBP > 160 may clinicdose 1 tablet before dinner twice daily.", lemma: "clinicdose", locale: "en", frequency: 2 },
  { source: "ถ้าความดันตัวบนมากกว่า 160 อาจกิน 1 เม็ด ก่อนอาหารเย็น วันละครั้ง.", lemma: "take", locale: "th", frequency: 1 }
])("binds the explicitly measured modal Amount to its original conditional action: $source", fixture => {
  const result = parseSig(fixture.source, { locale: fixture.locale,
    ...(fixture.lemma === clinicdose.code && { instructionActionMap: { clinicdose } }) });
  expect(result.meta.leftoverText).toBeFalsy();
  for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(raw)));
    const { fhir } = projectCanonicalCourse(course);
    expect(fhir).toHaveLength(1);
    expect(fhir[0]).toMatchObject({ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: fixture.frequency, when: ["ACV"] } } });
    const row = course.stages[0].administrations[0];
    expect(row.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160 });
    expect(row.syntax?.instructionGraph?.actions[0]).toMatchObject({
      modality: AdviceModality.May, predicate: { lemma: fixture.lemma }
    });
    if (fixture.lemma === clinicdose.code)
      expect(fhir[0].method?.coding?.[0]).toMatchObject(clinicdose.administrationMethod);
  }
});

it("retains both endpoints of the authored dose range", () => {
  const result = parseSig("If nausea may take 1 to 2 tablets before dinner twice daily.");
  expect(result.meta.leftoverText).toBeFalsy();
  for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(raw)));
    const { fhir } = projectCanonicalCourse(course);
    expect(fhir).toHaveLength(1);
    expect(fhir[0]).toMatchObject({ doseAndRate: [{ doseRange: { low: { value: 1, unit: "tab" },
      high: { value: 2, unit: "tab" } } }], timing: { repeat: { frequency: 2, when: ["ACV"] } },
      asNeeded: true });
  }
});
