import { expect, it } from "vitest";
import {
  AdviceModality, formatSig, getMedicationInstructionAction, importCanonicalCourse, parseSig,
  projectCanonicalCourse, toFhirR5Dosages
} from "../src/index";

const english = {
  take: "If nausea may take before dinner twice daily",
  hold: "If rash may withhold the dose",
  postposed: "May withhold the dose if rash",
  conditions: ["nausea", "rash"]
};
const thai = {
  take: "ถ้าคลื่นไส้ อาจกิน ก่อนอาหารเย็น วันละครั้ง",
  hold: "ถ้ามีผื่นอาจงดยา",
  conditions: ["คลื่นไส้", "มีผื่น"]
};

it.each([
  { ...english, first: "take", locale: "en" },
  { ...english, first: "hold", locale: "en" },
  { ...english, hold: english.postposed, first: "take", locale: "en" },
  { ...english, hold: english.postposed, first: "hold", locale: "en" },
  { ...thai, first: "take", locale: "th" },
  { ...thai, first: "hold", locale: "th" }
])("retains each local optional instruction without giving its sibling a schedule: $locale $first", fixture => {
  const first = fixture.first === "take";
  const source = first ? `${fixture.take}. ${fixture.hold}.` : `${fixture.hold}. ${fixture.take}.`;
  const result = parseSig(source, { locale: fixture.locale });
  expect(result.meta.leftoverText).toBeFalsy();
  for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(raw)));
    const { fhir } = projectCanonicalCourse(course);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(fhir).toHaveLength(2);
    const ordered = first ? members : [members[1], members[0]];
    for (const [i, lemma] of ["take", "withhold-administration"].entries()) {
      expect(fhir[i].timing).toBeUndefined();
      expect(fhir[i].doseAndRate).toBeUndefined();
      expect(fhir[i].asNeeded).not.toBe(true);
      const graph = ordered[i].syntax?.instructionGraph;
      expect(graph?.actions).toHaveLength(1);
      expect(graph?.actions[0]).toMatchObject({
        modality: AdviceModality.May, predicate: { lemma }
      });
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if",
        condition: expect.objectContaining({ text: fixture.conditions[i] }) }));
    }
    expect(ordered[0].syntax?.instructionGraph?.actions[0].args).toEqual(expect.arrayContaining(
      ["CV", fixture.locale === "th" ? "QD" : "BID"].map(normalized => expect.objectContaining({ normalized }))));
  }
});

it("uses the actual registered optional Action and does not decide whether a scheduled dose is withheld", () => {
  const defermed = { ...getMedicationInstructionAction("withhold-administration")!, code: "defermed",
    aliases: ["defermed"], display: "Defer medication" };
  const result = parseSig("Take 1 tablet daily at 8 pm. If rash may defermed the dose.",
    { locale: "en", instructionActionMap: { defermed } });
  expect(result.meta.leftoverText).toBeFalsy();
  for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course)]) {
    const input = JSON.parse(JSON.stringify(raw)), course = importCanonicalCourse(input);
    const { fhir } = projectCanonicalCourse(course);
    expect(fhir).toHaveLength(2);
    expect(fhir[0]).toMatchObject({ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, timeOfDay: ["20:00:00"] } } });
    expect(fhir[1].timing).toBeUndefined();
    expect(fhir[1].doseAndRate).toBeUndefined();
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members[0].predicate).toBeUndefined();
    expect(members[1].syntax?.instructionGraph?.actions).toContainEqual(expect.objectContaining({
      modality: AdviceModality.May, predicate: expect.objectContaining({ lemma: "defermed" }) }));
    expect(members[1].syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({
      kind: "if", condition: expect.objectContaining({ text: "rash" }) }));
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).not.toContain("unless rash");
  }
});

it("retains a selected negative restriction on its actual scheduled dose", () => {
  const result = parseSig("Take 1 tablet daily at 8 pm. If rash, do not take 1 tablet at 8 pm.");
  for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(raw)));
    const { fhir } = projectCanonicalCourse(course);
    expect(fhir).toHaveLength(1);
    expect(course.stages[0].administrations[0].predicate).toMatchObject({
      kind: "not", condition: { kind: "state", text: "rash" }
    });
    expect(fhir[0].timing?.repeat?.timeOfDay).toEqual(["20:00:00"]);
  }
});

it.each([
  { source: "If SBP > 160 may take 1 tablet before dinner twice daily. If rash may withhold the dose.", locale: "en", frequency: 2, rash: "rash" },
  { source: "If rash may withhold the dose. If SBP > 160 may take 1 tablet before dinner twice daily.", locale: "en", frequency: 2, rash: "rash" },
  { source: "If SBP > 160 you may take 1 tablet before dinner twice daily. May withhold the dose if rash.", locale: "en", frequency: 2, rash: "rash" },
  { source: "ถ้าความดันตัวบนมากกว่า 160 อาจกิน 1 เม็ด ก่อนอาหารเย็น วันละครั้ง. ถ้ามีผื่นอาจงดยา.", locale: "th", frequency: 1, rash: "มีผื่น" }
])("keeps permission to withhold distinct from the actual measured dose predicate: $source", fixture => {
  const result = parseSig(fixture.source, { locale: fixture.locale });
  expect(result.meta.leftoverText).toBeFalsy();
  for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(raw)));
    const { fhir } = projectCanonicalCourse(course);
    const measured = fhir.filter(item => item.doseAndRate?.length);
    expect(measured).toHaveLength(1);
    expect(measured[0]).toMatchObject({ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: fixture.frequency, when: ["ACV"] } } });
    const members = course.stages.flatMap(stage => stage.administrations);
    const dose = members.find(member => member.amounts?.length);
    expect(dose?.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160 });
    const graphs = members.flatMap(member => member.syntax?.instructionGraph ?? []);
    const advice = graphs.find(graph => graph.actions.some(action => action.predicate.lemma === "withhold-administration"));
    expect(advice?.actions).toContainEqual(expect.objectContaining({
      modality: AdviceModality.May, predicate: expect.objectContaining({ lemma: "withhold-administration" })
    }));
    const target = advice?.actions.findIndex(action => action.predicate.lemma === "withhold-administration");
    expect(advice?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: target,
      condition: expect.objectContaining({ text: fixture.rash }) }));
  }
});

it("retains a genuinely mandatory withholding predicate", () => {
  const result = parseSig("Take 1 tablet daily. If rash must withhold the dose.");
  expect(result.meta.leftoverText).toBeFalsy();
  for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(raw)));
    const dose = course.stages.flatMap(stage => stage.administrations).find(member => member.amounts?.length);
    expect(dose?.predicate).toMatchObject({ kind: "not", condition: { kind: "state", text: "rash" } });
    expect(projectCanonicalCourse(course).fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(1);
  }
});

it.each([
  ["or", "any"],
  ["and", "all"]
])("retains the actual %s of comparison guards when the measured cadence closes", (join, kind) => {
  const result = parseSig(`If SBP > 160 ${join} DBP > 100 may take 1 tablet before dinner twice daily. If rash may withhold the dose.`);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(raw)));
    const { fhir } = projectCanonicalCourse(course);
    const measured = fhir.filter(row => row.doseAndRate?.length);
    expect(measured).toHaveLength(1);
    expect(measured[0]).toMatchObject({ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 2, when: ["ACV"] } } });
    const dose = course.stages.flatMap(stage => stage.administrations).find(row => row.amounts?.length);
    expect(dose?.predicate).toMatchObject({ kind, conditions: [
      { kind: "measurement", name: "sbp", operation: "gt", value: 160 },
      { kind: "measurement", name: "dbp", operation: "gt", value: 100 }
    ] });
  }
});

it("does not lend a later dosage's recurrence across its independently authored sentence", () => {
  const result = parseSig("If SBP > 160 may take 1 tablet before dinner. Twice daily take 2 tablets after breakfast.");
  expect(result.meta.leftoverText).toBeFalsy();
  for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(raw)));
    const { fhir } = projectCanonicalCourse(course);
    expect(fhir).toHaveLength(2);
    expect(fhir[0]).toMatchObject({ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { when: ["ACV"] } } });
    expect(fhir[0].timing?.repeat?.frequency).toBeUndefined();
    expect(fhir[1]).toMatchObject({ doseAndRate: [{ doseQuantity: { value: 2, unit: "tab" } }],
      timing: { repeat: { frequency: 2, when: ["PCM"] } } });
    const [first, second] = course.stages.flatMap(stage => stage.administrations);
    expect(first.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160 });
    expect(second.predicate).toBeUndefined();
  }
});

it.each([true, false])("resolves each real measured Amount and separate optional guard (modal warnings first: %s)", warningsFirst => {
  const take = ["If SBP > 160 may take 1 tablet before dinner twice daily.",
    "If DBP > 100 should take 2 tablets after breakfast once daily."];
  const omit = ["If rash could withhold the dose.", "If nausea may withhold the dose."];
  const source = take.map((dose, i) => warningsFirst ? omit[i] + " " + dose : dose + " " + omit[i]).join(" ");
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(raw)));
    const { fhir } = projectCanonicalCourse(course), measured = fhir.filter(row => row.doseAndRate?.length);
    expect(measured).toHaveLength(2);
    for (const [i, [when, frequency]] of [["ACV", 2], ["PCM", 1]].entries()) {
      expect(measured[i]).toMatchObject({ doseAndRate: [{ doseQuantity: { value: i + 1, unit: "tab" } }],
        timing: { repeat: { when: [when], frequency } } });
    }
    const members = course.stages.flatMap(stage => stage.administrations);
    const measuredMembers = members.filter(member => member.amounts?.length);
    expect(measuredMembers.map(member => member.predicate)).toMatchObject([
      { kind: "measurement", name: "sbp", operation: "gt", value: 160 },
      { kind: "measurement", name: "dbp", operation: "gt", value: 100 }
    ]);
    const warnings = members.flatMap(member => member.syntax?.instructionGraph ?? [])
      .filter(graph => graph.actions.some(action => action.predicate.lemma === "withhold-administration"));
    expect(warnings).toHaveLength(2);
    for (const [i, [text, modality]] of [["rash", AdviceModality.Could], ["nausea", AdviceModality.May]].entries()) {
      const graph = warnings[i], toActionIndex = graph.actions.findIndex(action => action.predicate.lemma === "withhold-administration");
      expect(graph.actions[toActionIndex].modality).toBe(modality);
      expect(graph.relations).toContainEqual(expect.objectContaining({
        kind: "if", toActionIndex, condition: expect.objectContaining({ text })
      }));
    }
  }
});
