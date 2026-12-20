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
