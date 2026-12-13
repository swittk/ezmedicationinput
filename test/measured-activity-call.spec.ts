import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, FhirPeriodUnit, buildInstructionGraphExtension,
  formatSig, importCanonicalCourse, nextDueDoses, toDosageDetails, type CanonicalInstructionGraph, type FhirDosage
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

it.each([
  ["breakfast", "breakfast", "อาหารเช้า"],
  ["breakfast", "the morning meal", "มื้อเช้า"],
  ["cleaning", "cleaning", "ทำความสะอาด"]
])("keeps the measured %s condition on the call in %s and %s", (activity, enAnchor, thAnchor) => {
  const source = "If dizziness 30 minutes after " + activity + ", call the clinic.";
  const note = { url: "urn:clinic:condition-time-note", valueString: "complete original timing" };
  const graph: CanonicalInstructionGraph = {
    sourceText: source, sourceLocale: "en",
    actions: [{
      force: AdviceForce.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
      args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { en: "the clinic", th: "คลินิก" } }],
      span: { start: source.indexOf("call"), end: source.length - 1 }, sourceText: "call the clinic"
    }],
    relations: [{
      kind: AdviceRelation.If, toActionIndex: 0, span: { start: 0, end: 12 },
      condition: { role: AdviceArgumentRole.Condition, text: "dizziness", normalized: "dizziness",
        coding: { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness" },
        i18n: { en: "dizziness", th: "เวียนศีรษะ" } },
      conditionTiming: {
        role: AdviceArgumentRole.Activity, text: activity, normalized: activity === "breakfast" ? "CM" : activity,
        relation: AdviceRelation.After, quantity: { value: 30, unit: "min" },
        ...(enAnchor === "breakfast" ? {} : { i18n: { en: enAnchor, th: thAnchor } }),
        sourceId: "condition-time", sourceExtensions: [note],
        span: { start: source.indexOf("30"), end: source.indexOf(",") }
      }
    }]
  };
  const row: FhirDosage = {
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
    extension: [buildInstructionGraphExtension(graph)!]
  };
  const canonical = importCanonicalCourse(fresh([row]));
  for (const input of [fresh(canonical), fresh([row]), fresh(toDosageDetails([fresh(row)]))]) {
    const course = importCanonicalCourse(input);
    expect(course.stages[0].administrations[0].syntax!.instructionGraph!.relations![0])
      .toMatchObject({ kind: AdviceRelation.If, toActionIndex: 0, conditionTiming: {
        role: AdviceArgumentRole.Activity, quantity: { value: 30, unit: "min" }, relation: AdviceRelation.After,
        sourceId: "condition-time", sourceExtensions: expect.arrayContaining([note])
      } });
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    const enCondition = en.match(/\bif\s+([^.!?;]*?),\s*(?:then\s+)?call the clinic\b/iu)?.[1];
    const thCondition = th.match(/(?:ถ้า|หาก|เมื่อ)([^.!?;]*?)(?:[,，]\s*)?ให้โทรติดต่อคลินิก/u)?.[1];
    expect(enCondition).toMatch(/\bdizz(?:iness|y)\b/iu);
    expect(enCondition).toContain("30 minutes after " + enAnchor);
    expect(thCondition).toContain("เวียนศีรษะ");
    expect(thCondition).toContain("30 นาทีหลัง" + thAnchor);
    expect(en.split(enAnchor)).toHaveLength(2);
    expect(th.split(thAnchor)).toHaveLength(2);
    expect(en).not.toMatch(/\bCM\b/u);
    expect(th).not.toMatch(/\bCM\b/u);
    expect(nextDueDoses(input, {
      from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2,
      eventClock: { CM: "08:00" }, frequencyDefaults: { byFrequency: { "freq:1/d": ["11:00"] } }
    })).toStrictEqual(["2027-01-04T11:00:00+00:00", "2027-01-05T11:00:00+00:00"]);
  }
});
