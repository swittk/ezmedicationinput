import { describe, expect, it } from "vitest";
import {
  formatSig, importCanonicalCourse, parseInstructionGraphExtension, parseSig,
  projectCanonicalCourse, toFhirR5Dosages
} from "../src";
import { AdviceArgumentRole, AdviceRelation } from "../src/types";

const course = "Take 1 tablet daily for 21 days then stop for 7 days then repeat. ";
const packSources = [
  course + "เริ่มแผงใหม่หลังเว้นยา 7 วัน แม้ว่ายังมีประจำเดือนอยู่.",
  course + "Start a new pack after a medication break for 7 days even if menstrual bleeding continues."
];
const dysmenorrhea = "Take 1 tablet orally three times daily after meals as needed for menstrual cramps. เริ่มรับประทานเมื่อมีอาการปวดประจำเดือน หากปวดท้องน้อยมากขึ้นหรือมีไข้ให้พบแพทย์.";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const variants = (parsed: ReturnType<typeof parseSig>) => {
  const r5 = projectCanonicalCourse(importCanonicalCourse(fresh(toFhirR5Dosages(parsed.fhir, parsed.course))));
  const r6 = projectCanonicalCourse(importCanonicalCourse(fresh(parsed.fhirNext)));
  return [
    { graph: parsed.meta.canonical.clauses[0].instructionGraph, input: parsed.meta.canonical.course! },
    { graph: parseInstructionGraphExtension(r5.fhir[0].extension), input: fresh(r5.fhir) },
    { graph: parseInstructionGraphExtension(r6.fhirNext.step[0].component[0].extension), input: fresh(r6.fhirNext) }
  ];
};
const expectStandingCourse = (parsed: ReturnType<typeof parseSig>) => {
  expect(parsed.meta.canonical.clauses).toHaveLength(1);
  const clause = parsed.meta.canonical.clauses[0];
  expect(clause.dose).toMatchObject({ value: 1, unit: "tab" });
  expect(clause.schedule).toMatchObject({
    frequency: 1, period: 1, periodUnit: "d",
    duration: 21, durationUnit: "d", repeatCycle: { value: 28, unit: "d" }
  });
  expect(clause.clinicalAdjuncts?.condition).toBeUndefined();
};

describe("original OCP pack restart and medication onset", () => {
  it.each(packSources)("keeps the measured break and non-gating concession: %s", source => {
    const parsed = parseSig(source);
    expectStandingCourse(parsed);
    for (const { graph, input } of variants(parsed)) {
      expect(graph?.sourceText).toBe(source);
      expect(graph?.actions).toHaveLength(1);
      expect(graph?.actions[0]).toMatchObject({
        predicate: { lemma: "start-new-medication-pack" },
        relation: AdviceRelation.After,
        args: [{
          role: AdviceArgumentRole.Activity, conceptId: "medication-break",
          relation: AdviceRelation.After, quantity: { value: 7, unit: "d" }
        }]
      });
      expect(graph?.relations).toContainEqual(expect.objectContaining({
        kind: AdviceRelation.EvenIf, toActionIndex: 0,
        condition: expect.objectContaining({ conceptId: "menstruation-continuing" })
      }));
      const restored = importCanonicalCourse(input);
      expect(restored.cycleInterval).toMatchObject({ value: 28, unit: "d" });
      expect(restored.stages[0].administrations[0].predicate).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("1 tablet orally once daily for 21 days");
      expect(en).toContain("Start a new pack after a medication break for 7 days even if menstrual bleeding continues");
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("เริ่มแผงใหม่");
      expect(th).toContain("เว้นยา");
      expect(th).toContain("7 วัน");
      expect(th).toContain("แม้ว่ายังมีประจำเดือนอยู่");
      // The active course and its one pause precede independent restart advice.
      expect(en).toBe("Take 1 tablet orally once daily for 21 days. Then stop for 7 days. " +
        "Repeat this schedule every 28 days. Start a new pack after a medication break for 7 days " +
        "even if menstrual bleeding continues.");
      expect(th).toBe("รับประทานครั้งละ 1 เม็ด วันละครั้ง เป็นเวลา 21 วัน. จากนั้นเว้นยา 7 วัน แล้วทำซ้ำทุก 28 วัน. " +
        "เริ่มแผงใหม่หลังเว้นยา 7 วันแม้ว่ายังมีประจำเดือนอยู่.");
    }
  });

  it("retains the dysmenorrhea standing dose while registering its onset action", () => {
    const parsed = parseSig(dysmenorrhea);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toMatchObject({ value: 1, unit: "tab" });
    expect(clause.route?.code).toBe("26643006");
    expect(clause.schedule).toMatchObject({ frequency: 3, period: 1, periodUnit: "d", when: ["PC"] });
    expect(clause.prn).toMatchObject({ enabled: true, reason: { coding: { code: "266599000" } } });
    for (const { graph } of variants(parsed)) {
      expect(graph?.sourceText).toBe(dysmenorrhea);
      const index = graph?.actions.findIndex(action => action.predicate.lemma === "start-medication-use");
      expect(index).toBeGreaterThanOrEqual(0);
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: AdviceRelation.When, toActionIndex: index }));
    }
  });

  it("uses a provider-licensed measured activity without changing the standing course", () => {
    const parsed = parseSig(course + "Start a new pack after a treatment pause for 7 days.", {
      instructionConceptMap: {
        "a treatment pause": {
          code: "clinic-treatment-pause", role: AdviceArgumentRole.Activity,
          measuredActivity: true, display: "a treatment pause"
        }
      }
    });
    expectStandingCourse(parsed);
    for (const { graph } of variants(parsed)) {
      const action = graph?.actions.find(value => value.predicate.lemma === "start-new-medication-pack");
      expect(action?.args).toEqual([expect.objectContaining({
        role: AdviceArgumentRole.Activity, conceptId: "clinic-treatment-pause",
        relation: AdviceRelation.After, quantity: { value: 7, unit: "d" }
      })]);
    }
  });

  it("does not assign a duration to an activity without the provider's measured valence", () => {
    const parsed = parseSig(course + "Start a new pack after a treatment pause for 7 days.", {
      instructionConceptMap: {
        "a treatment pause": {
          code: "clinic-treatment-pause", role: AdviceArgumentRole.Activity,
          display: "a treatment pause"
        }
      }
    });
    expectStandingCourse(parsed);
    const action = parsed.meta.canonical.clauses[0].instructionGraph?.actions.find(
      value => value.predicate.lemma === "start-new-medication-pack"
    );
    expect(action?.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Duration, quantity: { value: 7, unit: "d" }
    }));
    expect(action?.args.find(argument => argument.role === AdviceArgumentRole.Activity)?.quantity).toBeUndefined();
  });
});
