import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceRelation, FhirPeriodUnit, compareDosages, combineMultilingualDosages,
  parseSig, importCanonicalCourse, toFhirR5Dosages, toDosageDetails, formatSig,
  nextDueDoses, calculateTotalUnits, type FhirDosage
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const forms = ["native", "r5", "r6"] as const;
const independentInput = (row: FhirDosage, form: typeof forms[number]) =>
  form === "native" ? importCanonicalCourse(row) : form === "r6" ? fresh(toDosageDetails([row])) : fresh(row);
const parsedViews = (source: string) => {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
};
const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
};

describe("FULL621954 root independent clinical ownership", () => {
  for (const located of [true, false]) it.each(forms)(
    "retains the registered wound qualifier against code-only PRN in %s: located=" + located,
    form => {
      const code = located ? "418363000:363698007=82169009" : "418363000";
      const suffix = located ? " at left knee" : "";
      const reason = (text?: string): FhirDosage => ({
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
        asNeeded: true, asNeededFor: [{ ...(text ? { text } : {}),
          coding: [{ system: "http://snomed.info/sct", code }] }]
      });
      const qualified = independentInput(reason("wound itching" + suffix), form);
      const plain = independentInput(reason("itching" + suffix), form);
      const alias = independentInput(reason("itch" + suffix), form);
      const codeOnly = independentInput(reason(), form);
      const saved = structuredClone([qualified, plain, alias, codeOnly]);
      expect(compareDosages(qualified, codeOnly).status).toBe("different");
      expect(compareDosages(codeOnly, qualified).status).toBe("different");
      expect(combineMultilingualDosages({ en: qualified, th: codeOnly }).ok).toBe(false);
      expect(compareDosages(plain, codeOnly).status).toBe("equivalent");
      expect(compareDosages(alias, plain).status).toBe("equivalent");
      expect(formatSig(qualified, "long", { locale: "en" }).toLowerCase()).toContain("wound itching" + suffix);
      expect([qualified, plain, alias, codeOnly]).toStrictEqual(saved);
    }
  );

  it.each([", then please call your doctor if bleeding continues.", ", then please call your doctor."])(
    "keeps the measured rinse indication before %s", tail => {
      const source = "Rinse 10 mL twice daily for 30 seconds when pain starts" + tail;
      for (const input of parsedViews(source)) {
        const saved = structuredClone(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        const member = members[0], graph = member.syntax!.instructionGraph!;
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(member.asNeeded).toBe(true);
        expect(member.predicate).toBeUndefined();
        expect(member.syntax?.prn?.reason).toMatchObject({ triggerPhase: "onset", coding: { code: "22253000" } });
        expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" }
        }));
        expect(graph.relations?.some(relation => relation.kind === AdviceRelation.When)).toBe(false);
        const call = graph.actions.findIndex(action => action.predicate.lemma === "call");
        expect(call).toBeGreaterThanOrEqual(0);
        if (tail.includes("if")) expect(graph.relations).toContainEqual(expect.objectContaining({
          kind: AdviceRelation.If, toActionIndex: call, condition: expect.objectContaining({ text: "bleeding continues" })
        }));
        expect(nextDueDoses(input, query)).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
          "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 40, unit: "mL", quantityKind: "maximum" });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("at onset of pain");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toMatch(/เมื่อเริ่ม(?:มี)?(?:อาการ)?ปวด/u);
        expect(course.instruction).toBe(source);
        expect(input).toStrictEqual(saved);
      }
    }
  );

  it.each([
    "Sprinkle the granules in applesauce with 5 mL of water",
    "Sprinkle the granules with 5 mL of water",
    "Sprinkle the granules before breakfast in applesauce with 5 mL of water",
    "Sprinkle the granules with breakfast, in applesauce with 5 mL of water"
  ])("keeps the accompaniment amount with water in %s", source => {
    for (const input of parsedViews(source)) {
      const saved = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], action = member.syntax!.instructionGraph!.actions[0];
      expect(member.amounts).toBeUndefined();
      expect(action.predicate.lemma).toBe("sprinkle");
      expect(action.args.some(argument => argument.role === AdviceArgumentRole.Amount)).toBe(false);
      const water = action.args.find(argument => argument.role === AdviceArgumentRole.Material &&
        argument.relation === AdviceRelation.With);
      expect(water?.text).toBe("5 mL of water");
      if (source.includes("applesauce")) {
        const applesauce = action.args.find(argument => argument.role === AdviceArgumentRole.Material &&
          argument.relation === AdviceRelation.In);
        expect(applesauce?.text).toBe("applesauce");
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toMatch(/\bin applesauce\b/iu);
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/with\s+5\s*mL\s+(?:of\s+)?water/iu);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .not.toMatch(/granules\s+5\s*mL/iu);
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(saved);
    }
  });
});

import { areDosagesEquivalent } from "../src";

describe("FULL622223 root condition and complete symptom ownership", () => {
  it.each([", then call your doctor", ", call your doctor"])(
    "keeps the sore-throat antecedent with Call after %s", tail => {
      const source = "Rinse 10 mL twice daily for 30 seconds if sore throat" + tail;
      for (const input of parsedViews(source)) {
        const saved = structuredClone(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        const member = members[0], graph = member.syntax!.instructionGraph!;
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(member.asNeeded).not.toBe(true);
        expect(member.predicate).toBeUndefined();
        expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" }
        }));
        const call = graph.actions.findIndex(action => action.predicate.lemma === "call");
        expect(call).toBeGreaterThanOrEqual(0);
        expect(graph.relations).toContainEqual(expect.objectContaining({
          kind: AdviceRelation.If, toActionIndex: call,
          condition: expect.objectContaining({ text: "sore throat" })
        }));
        expect(nextDueDoses(input, query)).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
          "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 40, unit: "mL" });
        expect(course.instruction).toBe(source);
        expect(input).toStrictEqual(saved);
      }
    }
  );

  it.each(forms)("compares registered wound-itch aliases by their complete meaning in %s", form => {
    const reason = (text?: string): FhirDosage => ({
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      asNeeded: true, asNeededFor: [{ ...(text ? { text } : {}),
        coding: [{ system: "http://snomed.info/sct", code: "418363000" }] }]
    });
    const left = independentInput(reason("wound itch"), form);
    const right = independentInput(reason("itching of wound"), form);
    const plain = independentInput(reason(), form);
    const saved = structuredClone([left, right, plain]);
    expect(compareDosages(left, right).status).toBe("equivalent");
    expect(compareDosages(right, left).status).toBe("equivalent");
    expect(areDosagesEquivalent(left, right)).toBe(true);
    expect(compareDosages(left, plain).status).toBe("different");
    expect(compareDosages(right, plain).status).toBe("different");
    expect([left, right, plain]).toStrictEqual(saved);
  });
});
