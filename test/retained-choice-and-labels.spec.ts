import { describe, expect, it } from "vitest";

import {
  AdviceForce, FhirPeriodUnit, withPrimitiveTranslation, buildInstructionGraphExtension,
  calculateTotalUnits, formatSig, hasUntranslatedText, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages, type CanonicalInstructionGraph
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const views = (parsed: ReturnType<typeof parseSig>) => [
  fresh(parsed.meta.canonical.course!),
  fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
  fresh(parsed.fhirNext)
];
const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
};


describe("Detached qualifications and counted changes", () => {
  const day = FhirPeriodUnit.Day;
  const fmt = (input: Parameters<typeof formatSig>[0], locale: string) =>
    formatSig(input, "long", { locale, realizationMode: "normalized" });
  const one = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  it("keeps a loading-dose qualifier on either of two equivalent role codings", () => {
    const standard = { system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered",
      _display: withPrimitiveTranslation(undefined, "en-GB", "Ordered") };
    const local = { system: "urn:clinic:roles", code: "ordered",
      _display: withPrimitiveTranslation(undefined, "en-GB", "Ordered for the loading dose only") };
    for (const coding of [[standard, local], [local, standard], [standard]]) {
      const row = { step: [{ component: [{ doseAndRate: [{ type: { coding }, rateQuantity: { value: 25, unit: "mL/h" } }] }] }] };
      for (const input of [row, fresh(importCanonicalCourse(row)), fresh(toFhirR5Dosages(row))]) {
        const text = fmt(input, "en-GB");
        expect(text).toContain("25 mL/h");
        expect(text.match(/for the loading dose only/giu) ?? []).toHaveLength(coding.length - 1);
      }
    }
  });

  it("does not assign the language of Take to independent method wording", () => {
    const sourceText = "Take 1 tablet";
    const graph = { sourceText, sourceLocale: "en", actions: [{
      predicate: { lemma: "take", display: "Take", semanticClass: "administer" },
      force: AdviceForce.Instruction, args: [], sourceText, span: { start: 0, end: sourceText.length }
    }], relations: [] } as CanonicalInstructionGraph;
    const text = "ป้ายด้วยไม้พันสำลี";
    const row = { ...one, extension: [buildInstructionGraphExtension(graph)!], method: { text } };
    for (const input of [row, fresh(importCanonicalCourse(row))]) {
      expect(fmt(input, "en")).toContain(text);
      expect(hasUntranslatedText(input, "en")).toBe(true);
    }
  });

  it("ends the retained choice at the third increased dose and resumes the maintenance clock", () => {
    const p = parseSig("Take 1 tablet twice daily 30 minutes before or 1 hour after breakfast at 20:00 for 7 days, " +
      "then increase only the 20:00 dose to 2 tablets for 3 doses, then take 1 tablet daily");
    for (const dosage of views(p)) for (const [branch, morning] of [["branch-1", "07:30"], ["branch-2", "09:00"]]) {
      const selected = importCanonicalCourse(dosage).stages[0].administrations.find(item => item.choice);
      expect(selected?.choice?.groupId).toBeTruthy();
      const options = { ...query, limit: 22, eventClock: { CM: "08:00", PCM: "08:00", ACM: "08:00" },
        alternativeChoices: { [selected!.choice!.groupId]: branch } };
      const expected = [];
      for (let date = 1; date <= 12; date++) {
        const prefix = "2027-01-" + (date < 10 ? "0" : "") + date + "T";
        if (date <= 10) expected.push([prefix + morning + ":00+00:00", 1]);
        expected.push([prefix + "20:00:00+00:00", date >= 8 && date <= 10 ? 2 : 1]);
      }
      const details = nextDueDosesDetailed(dosage, options);
      expect(details.map(item => [item.time, item.administration.amounts?.[0].quantity?.value])).toEqual(expected);
      expect(nextDueDoses(dosage, options)).toEqual(expected.map(item => item[0]));
      const tail = { ...options, from: "2027-01-11T00:00:00Z", limit: 2 };
      expect(nextDueDoses(dosage, tail)).toEqual(expected.slice(-2).map(item => item[0]));
      expect(calculateTotalUnits({ ...options, dosage, durationValue: 12, durationUnit: day }))
        .toMatchObject({ totalUnits: 25, unit: "tab", quantityKind: "scheduled" });
    }
  });
});
