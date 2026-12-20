import { expect, it } from "vitest";
import { AdviceModality, getMedicationInstructionAction, importCanonicalCourse, parseSig,
  projectCanonicalCourse, toFhirR5Dosages } from "../src/index";

const clinicrinse = { ...getMedicationInstructionAction("rinse")!, code: "clinicrinse",
  aliases: ["clinicrinse"], display: "Clinic rinse" };

it.each([
  { source: "If dizzy may rinse the mouth.", action: "rinse", modality: AdviceModality.May, finding: "dizzy" },
  { source: "If dizzy, can rinse the mouth.", action: "rinse", modality: AdviceModality.Can, finding: "dizzy" },
  { source: "If dizzy may rinse the mouth after meals.", action: "rinse", modality: AdviceModality.May, finding: "dizzy",
    time: "meals" },
  { source: "If rash may hold your breath briefly.", action: "hold", modality: AdviceModality.May, finding: "rash" },
  { source: "If rash may cause nausea.", action: "cause", modality: AdviceModality.May, finding: "rash" },
  { source: "If dizzy may clinicrinse the mouth.", action: "clinicrinse", modality: AdviceModality.May, finding: "dizzy" },
  { source: "ถ้าเวียนหัวอาจบ้วนปาก.", action: "rinse_mouth", modality: AdviceModality.May, finding: "เวียนหัว", locale: "th" },
  { source: "ถ้าคลื่นไส้ อาจบ้วนปาก.", action: "rinse_mouth", modality: AdviceModality.May, finding: "คลื่นไส้", locale: "th" },
  { source: "อาจบ้วนปากถ้าคลื่นไส้.", action: "rinse_mouth", modality: AdviceModality.May, finding: "คลื่นไส้", locale: "th" }
])("adds no medication dosage to the selected authored conditional advice: $source", fixture => {
  const result = parseSig(fixture.source, { locale: fixture.locale ?? "en",
    ...(fixture.action === clinicrinse.code && { instructionActionMap: { clinicrinse } }) });
  expect(result.meta.leftoverText).toBeFalsy();
  for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(raw)));
    const { fhir } = projectCanonicalCourse(course);
    expect(fhir).toHaveLength(1);
    expect(fhir[0].doseAndRate).toBeUndefined();
    expect(fhir[0].timing).toBeUndefined();
    expect(fhir[0].asNeeded).not.toBe(true);
    const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
    const action = graph?.actions[0];
    expect(action).toMatchObject({ modality: fixture.modality, predicate: { lemma: fixture.action } });
    if (fixture.time) expect(action?.args).toContainEqual(expect.objectContaining({ role: "time", text: fixture.time }));
    expect(graph?.relations).toContainEqual(expect.objectContaining({
      kind: "if", toActionIndex: 0, condition: expect.objectContaining({ text: fixture.finding })
    }));
  }
});

it.each([true, false])("an independent conditional advice neither restricts nor borrows the other dose (advice first: %s)", first => {
  const advice = "If dizzy may rinse the mouth.", dose = "Take 1 tablet after dinner daily.";
  const result = parseSig(first ? `${advice} ${dose}` : `${dose} ${advice}`);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(raw)));
    const { fhir } = projectCanonicalCourse(course);
    expect(fhir).toHaveLength(2);
    expect(fhir.filter(row => row.doseAndRate?.length)).toEqual([expect.objectContaining({
      doseAndRate: [{ doseQuantity: expect.objectContaining({ value: 1, unit: "tab" }) }],
      timing: expect.objectContaining({ repeat: expect.objectContaining({ frequency: 1, when: ["PCV"] }) })
    })]);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members.find(row => row.amounts?.length)?.predicate).toBeUndefined();
    const graph = members.find(row => !row.amounts?.length)?.syntax?.instructionGraph;
    expect(graph?.actions[0]).toMatchObject({ modality: AdviceModality.May, predicate: { lemma: "rinse" } });
    expect(graph?.relations).toContainEqual(expect.objectContaining({
      kind: "if", toActionIndex: 0, condition: expect.objectContaining({ text: "dizzy" })
    }));
  }
});

it("retains independently authored predicate scope on two different optional procedures", () => {
  const result = parseSig("If dizzy may rinse the mouth. If rash may hold your breath briefly.");
  expect(result.meta.leftoverText).toBeFalsy();
  for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(raw)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    for (const [index, [lemma, finding]] of [["rinse", "dizzy"], ["hold", "rash"]].entries()) {
      const graph = members[index].syntax?.instructionGraph;
      expect(members[index].amounts?.length ?? 0).toBe(0);
      expect(graph?.actions[0]).toMatchObject({ modality: AdviceModality.May, predicate: { lemma } });
      expect(graph?.relations).toContainEqual(expect.objectContaining({
        kind: "if", toActionIndex: 0, condition: expect.objectContaining({ text: finding })
      }));
    }
  }
});
